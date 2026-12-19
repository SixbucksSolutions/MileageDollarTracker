# Mileage Dollar Tracker

A personal tracker for keeping United MileagePlus Premier Silver status from year to year.

## Why it exists

United is removing the qualification path that combined a minimum number of segments with a lower
spend threshold. Without it, Silver depends on how much is spent on qualifying flights, so it helps
to know what each flight is actually worth toward status.

This project records past flights and works out the averages that matter:

- **PQP per dollar spent**, to show how close each ticket comes to United's revenue-based earning
  rate. Partner flights, award tickets and fare components that earn nothing all pull it down.
- **PQP per flight and per Premier qualifying flight (PQF)**, to estimate how many more trips a
  year needs at the current rate.
- **Dollars per flown mile**, to compare routes and cabins.

## What it is for

Every year the tracker should answer one question early enough to act on: **at the current pace, is
Silver on track?** If it isn't, the shortfall shows what would close the gap, such as one more trip,
buying up to a premium cabin or switching a partner itinerary to a United ticket.

The answer has to read at a glance on a phone, so that it prompts a booking early: in March, a
pace that looks well short is the cue to book a trip months ahead (Terry, 2026-12-09: "Want a quick
glance to motivate me to book fun flights in advance").

Thresholds change from year to year, so each qualification year has its own Silver and Gold
requirements. They are kept per year in a committed JSON config file, each with United's page as its
source, rather than written into the code (Terry, 2026-12-10).

The first target is **Silver for 2028, earned by 2027 activity**, the first year under the new rules.
Gold for 2028 is the goal Terry would rather reach (2026-12-09), so the app tracks both, but "Silver is
the only realistic target for now" (Terry, 2026-12-15), so a page that shows both leads with Silver.
As reported when they were announced, 2027 activity no longer counts PQF: Silver needs 6,000 PQP
and at least four flights operated by United or United Express, and partner flights don't count
toward the four. Starter PQP goes only to members with an eligible United credit card. Epic v0.05
holds the detail, which is checked against United's own page before it is entered.

## Data per flight

| Field | Notes |
|---|---|
| Date | Departure date; it decides which qualification year the flight counts toward |
| Route | Origin and destination airports |
| Airline | Always `UA`, a deployment setting: Terry's status is with United, and another airline would be a code change. United Express flights are `UA` |
| Flight number | From 1 to 9999, shown after the airline, such as `UA 1234` |
| Cabin | `Economy`, `Economy Plus`, `Premium Plus`, `Polaris` or `First`, as the table below says |
| Fare class | One letter, for example `Y`, `K` or `J` |
| Price paid | The base airfare, without taxes or fees: the fare share that earns PQP. A ticket with several flights has its airfare split across them in proportion to the PQP United posted for each, with any leftover cent on the last flight, so that the parts add up to the ticket's airfare (Terry, 2026-12-10). From v1.07, a flight on a ticket takes its price from the ticket's split and its price cannot be typed, while a flight with no ticket keeps a typed price (Terry, 2026-12-18). In US dollars only: a fare charged in another currency is entered in dollars as charged (Terry, 2026-12-18). Optional; a flight with no price is estimated at its PQP for the flight ratios, as "Flight ratios" under After v1.0 says |
| PQP earned | As posted to the MileagePlus account |
| PQF | Whether it counted as a Premier qualifying flight; from 2027 activity on, United no longer counts PQF |
| Miles flown | Distance flown, for the dollars-per-mile comparison. Typed by hand until v1.07, which works it out for every flight as the great-circle distance between its two airports, from the airport table, and drops the field from the flight form (Terry, 2026-12-18) |

A cabin MUST have the same name on every page: the flight form, the flight list, a flight's own page and
the trips on `/years` (Terry, 2026-12-17: "Rename both"; card #167). The names are in one table, `CABINS`
in `src/lib/flight-format.ts`, and every page takes them from it. The database, the API's JSON, the import
and the export carry the stored value and never the name:

| Stored value | Name on every page |
|---|---|
| `economy` | Economy |
| `premium_economy` | Economy Plus |
| `premium_plus` | Premium Plus |
| `business` | Polaris |
| `first` | First |

`premium_economy` MUST NOT be called Premium Plus, which is another United cabin, because Terry's Economy
Plus flights are saved with it. United's Premium Plus is `premium_plus` (Terry, 2026-12-17: "That's a
product I'm likely to use at some point"; card #168), and the form lists it after Economy Plus, in the
order of the table. The cabin Economy Plus is also not the `Economy Plus` in the description of a PQP
activity row, which is the purchase of a seat and has no cabin.

## Privacy

RFC 2119 keywords; the capitals are load-bearing.

This repository is public. **Flight history, prices and MileagePlus account details MUST NOT be
committed.** In the hosted app they live in the platform's data store. Local copies, such as exports
or imports, go in `data/`, which `.gitignore` excludes. Only code, docs and clearly fictional sample
data MAY be committed.

**The hosted app MUST require sign-in for every page and API route**, because it serves personal
data from a public URL.

## Stack

Decided 2026-12-08:

| Part | Choice |
|---|---|
| Frontend | Svelte with TypeScript (SvelteKit) |
| Backend | TypeScript, as SvelteKit server routes |
| Hosting | Cloudflare Workers, one Worker serving both |
| Database | Cloudflare D1 |
| Sign-in | Cloudflare Access with Google login, in front of every route |
| Tooling | SvelteKit 3 with `@sveltejs/adapter-cloudflare`, and Cloudflare's `cf` CLI rather than `wrangler`, which Cloudflare's docs now describe as replaced (added 2026-12-09) |
| Types and lint | TypeScript 7.1, which `svelte-check` runs on `.svelte` files through `@sveltejs/ts-content-mapper`; Oxlint, with `oxlint-tsgolint` for the rules that need type information; ESLint with `eslint-plugin-svelte` for the Svelte rules alone, reading TypeScript through Babel's parser; and Prettier (card #169, 2026-12-17). `typescript-eslint` does not run on TypeScript 7, so card #170 brings it back when it does, with the rules the move lost |
| Deploys | GitHub Actions only, with the Cloudflare token kept as a secret of the `production` environment, limited to `main` |
| API | A JSON API under `/api/<version>/`, where the version is the date its contract was set, such as `/api/2026-12-21/` (Terry, 2026-12-09: "date rev the API. /api/YYYY-MM-DD/..."), with HTTP verbs on resources: `GET` and `POST .../flights`, `GET`, `PUT` and `DELETE .../flights/<id>`, `POST .../flights/imports` for a bulk import, and `GET` and `POST .../pqp-activity` with `GET`, `PUT` and `DELETE .../pqp-activity/<id>`, `GET .../years` and `GET .../years/<yyyy>`, `GET .../export`, `GET .../export/flights.csv` and `GET .../export/pqp-activity.csv` for the export, and `GET .../status` for the schema version and the latest backup's state. A new method or a breaking change MUST get a new date, and so MUST a change to a rule that the pages' reader checks, such as the pace's 120%, though the JSON keeps its shape (`src/lib/api.ts` says why), and a deployed version's contract MUST NOT change in a way that breaks a caller. A backwards-compatible change, such as a new optional field, keeps the date (Terry, 2026-12-09: "Only bump date on new methods or breaking changes, backwards compat can keep same date"). The pages write through it, and later work such as the import and the export builds on it (Terry, 2026-12-09: "Let's pull API enhancements in as early as possible, a lot of work falls out of that"). It sits behind the same Access check as every page |
| Browser | JavaScript is required, through v1.0 (Terry, 2026-12-09: "let's require JS for v1.0. as I'm the only user it's very safe. Simplifies a lot"). Pages need not work without it, and show a notice when it is off. The browsers are current Chrome on Terry's PC and Chrome on iOS 27.2, which runs Safari's engine, on an iPhone 16 Pro (402 by 874 CSS pixels in portrait, at 3 device pixels per CSS pixel), and the app is built for ECMAScript 2025 and refuses an older browser with a notice (Terry, 2026-12-09: "Not just ANY JS but recent JS"). The server still checks every request in full, because a request does not have to come from the app's own pages |

**Why Cloudflare over AWS serverless:** the app has one user and a few dozen visits a year, so load
doesn't matter. The deciding factors are how easy it is to write and how cheap it is to host, and
Cloudflare wins on both:

- **One language and one deploy.** SvelteKit server routes keep the frontend and backend in
  TypeScript in a single Worker. The AWS option meant a Rust Lambda behind API Gateway, a separately
  hosted frontend and a second toolchain.
- **Sign-in without writing any.** Cloudflare Access puts a Google login in front of the Worker and
  allows only the owner's Google account. The Worker still verifies the token Access adds to each
  request (`Cf-Access-Jwt-Assertion`), so a request that bypasses Access is refused. The one
  exception to the owner's Google account is the export's Access service token, which reaches only
  the export (card #79). The AWS equivalent is Cognito plus wiring in the app.
- **Cost.** The account already has a Workers Paid plan. This app's usage fits within that plan's
  included Workers and D1 allowances and Access's free tier, so it adds no hosting cost.

**Why the pages are not a static site rebuilt on each write** (considered and turned down,
2026-12-12, Terry agreeing with the architect). The pages are read far more often than written, so
building them as static HTML after every save was weighed. Four things decided against it:

- **It would drop the Worker's check.** A static file is served before the Worker runs, so a built
  page holding Terry's data would have only Access in front of it, which the Privacy rules in
  AGENTS.md forbid. Making the Worker check the token before every file would run the Worker on
  every read anyway.
- **The build has nowhere safe to run.** Only GitHub Actions holds the Cloudflare token, and its
  logs and caches are public, so personal data MUST NOT be built there, as with an export or a
  backup. Rendering into R2 from the Worker on each save would be a cache, not a static site.
- **`/pace` and `/years` change with the date, not only with a save,** so they would need a nightly
  rebuild too, and a save would show stale figures until each rebuild ended.
- **Nothing is slow.** One user and a few hundred rows read from D1 in milliseconds.

The single-page app (epic v1.1, #83) gets most of the benefit: a static app shell with no personal
data, and the data through the token-checked API. If reads ever do become slow, the next step is
to cache the computed figures on the server, keyed to the last save and the date, not to build
pages ahead of time.

## Milestones

Each milestone is one epic, ending in a demo Terry can see. Its stories are laid out when the epic
starts, not before. Each epic is tracked on the project's localswim board.

Sign-in is part of v0.01 rather than an epic of its own, so that nothing is ever deployed without it
(Terry, 2026-12-09). The epics after it moved up one version.

| Epic | Delivers | The demo |
|---|---|---|
| v0.01 Skeleton and sign-in | The SvelteKit app on one Worker with Cloudflare's `cf` CLI, type checking, linting, tests and CI, a D1 database bound to it, Cloudflare Access with Google login allowing only Terry's account, the Worker's check of the Access token on every route, and one deployed page behind that sign-in | Terry signs in with Google and the page loads from its `workers.dev` URL; another Google account is refused; a request without the token is refused; CI passes on a pull request |
| v0.02 Flights | The flight table in D1 and pages to add, edit, delete and list flights with every field in "Data per flight" | Terry enters a flight, reloads, edits it and deletes it |
| v0.03 History import | An airport table of every airport worldwide with scheduled service, from OurAirports' public-domain data, committed to the repo (Terry, 2026-12-09, widened from the US so that no committed list points at his airports), which the flight form autocompletes from and the server and API check every code against (Terry, 2026-12-09), then CSV import of past flights from a local file, with a preview, validation and a duplicate check before anything is saved | Terry imports his past flights and sees them listed, with duplicates and bad rows reported, not saved |
| v0.04 Flown miles | Moved after v1.0 on 2026-12-10, so no epic delivers it before then; the version number is not reused | None |
| v0.05 Qualification years | Each qualification year's Silver and Gold thresholds in a committed JSON config file; PQP from anything but a United flight, such as purchases, card spend, starter PQP and partner flights, kept as PQP activity that the import saves and Terry can enter by hand; flights and activity grouped by the year they count toward; and each year's totals against its thresholds, on a page and through the API | Terry re-imports his activity file and sees how he made Silver for 2027, and by how much |
| v0.06 Pace and projection | A straight-line pace as of the later of today and the latest entered flight's date: the share of each target reached against the share of the year gone by then, so that a quiet stretch with no later flight booked shows the gap growing day by day, while a quiet stretch before a booked flight does not, because the booked flight moves the date forward with its PQP (Terry, 2026-12-09; he often books 6 to 10 months ahead), the date the target is reached if that rate holds, and the shortfall at December 31 if it is not (Terry, 2026-12-09: "based on latest entered flight, you'll be at 10% of SIlver at 8% of the year. If you sustain that rate, you'll hit silver in Nov"). It covers every year that is not over and has thresholds, Silver and Gold on their PQP-only threshold, and says "On pace" only when the projected year-end is at least 120% of the threshold (Terry, 2026-12-10: err toward booking more travel). It is on a `/pace` page that the root address opens. The import also corrects a saved flight whose posted PQP or PQF differs from what was entered at booking, folded in from v0.07. Slope estimates and statistics wait until after v1.0 | Partway through a year, the page says something like "10% of Silver at 8% of the year; at this rate, Silver in November" |
| v0.07 Booked flights | Folded into v0.06 on 2026-12-10: v0.05 already counts a booked flight as an ordinary flight dated after today, and v0.06 has the import correct its PQP and PQF once it posts. The version number is not reused | None |
| v0.08 Export and polish | CSV and JSON export of all data through a new API date, callable by Terry signed in and by an unattended script with an Access service token that reaches only the export; a daily backup of every table to a private R2 bucket by the Worker's own cron, keeping the last 90, with a dispatched drill that restores the latest to a scratch D1 database; and `/pace` and `/years` guarded in CI at the phone's size, while the lists, forms and import stay desktop pages (Terry, 2026-12-11) | Terry exports his data, restores a backup to a scratch database, and checks status on his phone |
| v1.0 Production | The app on its own domain, with all of Terry's history entered and 2027's tracking live | Terry opens it on his phone, signs in with Google and sees his 2027 Silver pace |
| v1.1 Single-page app | Every page drawn in the browser from the JSON API, so the API is the app's only path to its data, and an optional idempotency key on the flight `POST`. First after v1.0 because it changes how every page loads, and later epics add pages | Every page works as before, loaded through the API, and a retried add saves one flight |
| v1.02 Visual design | Real typefaces, a colour palette and a considered look for every page, and a favicon. Terry pulled it ahead of the function epics on 2026-12-14, so that every later page is drawn in it from the start | On a computer and on his phone, Terry uses every page in the design he chose |
| v1.03 Burndown rate | The burndown rate toward Silver and toward Gold for each paced year, shown on `/pace` and `/years` as a badge and a safety margin. First of the function epics because every later projection builds on it | On his phone and on a computer, Terry sees each paced year's badge, and its safety margin or shortfall |
| v1.04 Pace graph | An estimate of the PQP at December 31 from the flown and booked total and Terry's own PQP a month, for flights and for activity, and a horizontal bar for each tier that is not impossible: flown or booked on the left, projected stacked on it, each as a share of the PQP the tier needs (Terry, 2026-12-15) | On his phone Terry sees the bar under each tier's badge on `/years`; on a computer, the bar and the projected PQP as a short sum |
| v1.05 Pace insight | Under a `FLY MORE` tier, what is still to book to reach `Safe`, and under an `ON PACE` one to stay there, in PQP and in trips by cabin from Terry's own history, and an estimate that a booking never lowers | On a computer, Terry sees what it would take to get back on target, in trips by cabin |
| v1.06 Confidence and what-ifs | The confidence projection and the what-ifs, on v1.03's and v1.05's rates | Terry sees his chance of reaching Silver and Gold, and how one more trip would change it |
| v1.07 Flight costs | Flown miles, a ticket record that splits one fare across its flights by PQP, and the flight ratios | Terry enters a ticket of two flights and sees each flight's ratios and his averages |
| v1.08 Phone layout | The phone as a funnel to a computer: it says the year is fine, or sends Terry to a computer to find out why not (Terry, 2026-12-18). On a phone the header links only `/pace` and `/years`, and every other page shows one line saying to open it on a computer, in v1.02's design | On his phone Terry reaches only `/pace` and `/years`, and any other page tells him to open it on a computer |
| v1.09 Upkeep in 2027 | The export token's renewal before December 11, 2027, and later dated chores. Done whenever its date comes, ahead of the epics before it if need be | The export check passes with the renewed token |

## After v1.0

Planned by Terry for after v1.0. At his request on 2026-12-12 ("Get all cards into epic cards"), the
architect grouped them into the epics v1.1 to v1.6, cards #83 to #88, and Terry kept that order on
2026-12-12. On 2026-12-14 Terry made the burndown rate and the pace graph epics of their own (cards
#40 and #108), put a new visual design epic first (card #111), and made every version after v1.1
two-digit, so the epics are now v1.02 to v1.09, as the milestone table above shows. An epic's stories
MUST NOT be laid out until Terry says so for that epic.

| Idea | Epic |
|---|---|
| Single-page app, idempotent add | v1.1 |
| Visual design | v1.02 |
| Burndown rate | v1.03 |
| Pace graph | v1.04 |
| Recovery estimate, recovery by cabin | v1.05 |
| Confidence projection, what-ifs, a safety margin that shrinks | v1.06 |
| Flown miles, flight ratios | v1.07 |
| Phone layout for every page | v1.08 |

What each idea adds:

| Idea | What it adds |
|---|---|
| Visual design | Typefaces, colours and the look of every page (Terry, 2026-12-09), pulled ahead of the function epics to v1.02 (Terry, 2026-12-14: "I'm gonna want real fonts and a site that doesn't look like MySpace from 1995") |
| Burndown rate | A projection rate where 1.00 is the ideal straight-line burndown that reaches the target, such as 6,000 PQP, exactly on December 31 (Terry, 2026-12-09). Settled with Terry on 2026-12-15 (card #40): "On pace" still starts at 120%, a rate of 1.20, because it means "land with margin to spare"; Silver and Gold each have a rate, with Silver's the prominent one; a tier with nothing to project, because it is met, its PQP is reached or the year has no PQP, shows no rate; it has two decimals and always rounds down; and it shows on `/pace` and `/years`, beside its verdict. At the demo the same day Terry dropped the number from both pages ("Let's drop the rate as it's extra"): the pages show a badge, MET, ON PACE, FLY MORE or IMPOSSIBLE, with the safety margin or the projected share of the required PQP (cards #141 and #142), and the rate stays in the API |
| Confidence projection | A simulation of the rest of the year drawn from Terry's travel history, weighting recent years more, with flown flights, booked flights and expected bonuses counted as known, giving the chance of reaching each target, such as Silver and Gold, and a likely year-end range. The range narrows to nothing on December 31, roughly with the square root of the days left, and narrows in a step when a flight is booked (Terry, 2026-12-09, keeping it after v1.0 when offered v0.06). Settled with Terry on 2026-12-17 (card #85), with a mockup: the chance replays his own past, drawing the rest of the year from his past trips and activity at the same time of year, the last 12 months weighted most, with flown and booked PQP counted as known ("Yes, replay my past"); it shows beside each tier's badge and does not change the badges ("Yes, chance beside"); the likely range is the middle 80% of the simulated year-ends, rounded toward behind ("p80 feels right"); and it shows on `/years` on a computer only ("Yes, computer only"). The architect's choices: the simulation is seeded from the date, so a page gives the same figures all day; it runs in the Worker; each remaining month is drawn from a past 12-month window, each window back weighing half the one after it; the range rounds down to a whole 100 PQP; and a chance shows beside `ON PACE` and `FLY MORE` only |
| A safety margin that shrinks | The 120% that `ON PACE` and the `Safe` mark ask for could come down as more of the estimate is booked and less of it is projected, because booked PQP needs less padding (Terry, 2026-12-15, as a note for the far future). It belongs with the confidence projection, whose range narrows for the same reason. Until then the margin stays a fixed 20%. Terry kept it fixed in v1.06 on 2026-12-17 (card #85, "Yes, keep 120%"), because changing it moves every badge and list of v1.03 to v1.05, so it is left for a later epic |
| Flown miles | Each flight's flown miles worked out from the airport table, which was epic v0.04. Moved after v1.0 because 2027's Silver and Gold are earned on PQP and United-operated flights, not miles, and the only use of flown miles is dollars per mile, a flight ratio (Terry, 2026-12-10, on the architect's recommendation) |
| Flight ratios | PQP per dollar, dollars per flown mile and PQP per flight, for each flight and on average. Moved out of v0.04 (Terry, 2026-12-09: "We need MVP basic data in 1.0, cute stats and all is after it Works"). They bring a ticket record: one airfare with its flights linked to it, which the app splits across them by PQP, as "Data per flight" says, instead of Terry splitting it by hand (Terry, 2026-12-10). Splitting by PQP follows United's own split of the fare without knowing its rule, so every flight of a ticket has the same PQP per dollar. A cabin upgrade bought with money is a separate purchase, not part of a flight's price: its PQP, if United posts any, is PQP activity. Seats bought with miles carry no price and no PQP. Settled with Terry on 2026-12-18 (card #86): a ticket is entered on a ticket page, on a computer, by picking flights that have no ticket yet, past or booked, and typing the base airfare once, and the page shows each flight's share before it is saved; the ratios of each flight are on the flight list and its own page, and on `/years` the year's averages and one row per cabin he flies (Economy Plus, Premium Plus, First and Polaris), a cabin with no priced flights left out, all on a computer only; in the list of what to book on `/years`, each cabin's trips show a rough cost, the PQP to book over that cabin's PQP per dollar, rounded up ("Both"); an average is the totals divided, not the mean of each flight's ratio, and says how many flights it covers; and a flight with no price gets an estimated price equal to its PQP, marked `est.`, because PQP runs about one to the dollar ("Total PQF for a trip is a good proxy for what I spent", read as PQP). A real price always wins over an estimate. Estimates count in dollars per mile and the cost to book, but not in PQP per dollar, which an estimate makes 1.00 by definition; on United's own fares PQP per dollar sits near 1.00 anyway, and Terry kept it. No import of past fares is built |
| What-ifs | One more trip at the average rate, or a cabin upgrade, and how each would change the projection. Moved out of v0.07 on the same day. Settled with Terry on 2026-12-17 (card #85, "Yes, per cabin"): one row per cabin he flies, one more typical trip in it (card #162), giving each tier's chance, such as "Chance of Gold with one more trip" and Polaris 64%. Economy is not listed. A cabin upgrade waits, because the app cannot tell what PQP an upgrade adds |
| Recovery estimate | What it would take to get back on target from today: the PQP rate needed for the rest of the year, set against Terry's own history, such as "You need 84% of your highest PQP-a-year rate, from today, to reach Silver", so that he knows whether to book much more travel or a premium cabin (Terry, 2026-12-09). On 2026-12-17 he left the rate out ("Trips alone"), so v1.05 shows the recovery by cabin only |
| Recovery by cabin | The recovery estimate broken out by how Terry flies: his typical PQP per trip in economy, Economy Plus, First and Polaris (United's lie-flat business cabin, on international flights and some long domestic ones such as Hawaii), from his own history. The cabin entered for each flight sets its tier, not whether the route is domestic. It turns the gap into trips, such as "9 more economy trips, or 4 in First, or 1 international business round trip", so that it says when only premium cabins can close it (Terry, 2026-12-09). Settled with Terry on 2026-12-17 (card #84): the trips aim for `Safe`, 120%; a trip is "Home to home", every flight from leaving home until he is back; a booking never lowers the estimate ("Never lower it", card #158); economy is never listed ("I legit never fly it anymore"); and the cabins have the names that every page shows, Economy Plus, First and Polaris (card #167). The architect's choices, which Terry was shown with the mockup: the trips are all those still to book, not extras on top of his usual flying; a cabin's PQP is the median of his past trips in it; a trip counts as the best cabin on any of its flights; and a cabin he has never flown is left out |
| Idempotent add | Done in v1.1 (card #103): an optional `Idempotency-Key` header on the API's flight and PQP activity `POST`, generated once per add form, so that retrying an add whose answer was lost cannot create a duplicate. Optional, so it keeps the API's date. The Status section describes it (review of PR #26, 2026-12-09; Terry, 2026-12-13, on #83) |
| Single-page app | Done in v1.1 (epic #83, into which card #63 was folded): every page is drawn in the browser from the JSON API, so the API is the app's only way to its data. Server-side rendering is off, no page has a server load, the app shell carries no personal data, and every API route still checks the Access token. A check in CI keeps the shell free of data (Terry, 2026-12-10; Development describes it) |
| Phone layout for every page | OBE: planned on 2026-12-11 as the flight and activity lists, the forms and the import page laid out for a phone, and overtaken by Terry's rule of 2026-12-15 that the phone is for a glance and by his answers on 2026-12-18 (card #87): "Phone is a funnel to PC -- it should say 'you're good' or 'find out why not'", and of the links to computer pages, "Just make it so I can't on the phone". v1.08 builds the funnel instead: only `/pace` and `/years` are phone pages, the header on a phone links only them, every other page on a phone shows one line saying to open it on a computer, and no line is added under `FLY MORE`, whose badge is the call to action |
| Pace graph | Settled with Terry from two mockups on 2026-12-15, at v1.03's demo (card #108): "as a visual learner that gives me really actionable data at a glance". `/years` heads its totals `PQP Earned/Booked`, then shows `Projected PQP`: the current total and its date, the projected flight PQP and the projected activity PQP, each with the months remaining, and the estimated PQP by December 31. Under each tier's badge a horizontal bar, for a tier that is not `IMPOSSIBLE`, has what is flown or booked on the left and what is projected stacked on it, with each one's share of the tier's PQP and two marks, the tier's threshold and 120% of it, `Safe`, which is what he strives for. The bar shows on a phone too, and the projected list on a computer only. The architect's choices, which Terry was shown with the mockups: the monthly rates come from his last 12 months; flights are projected from the last booked flight, so that booked months are not counted twice, and activity from today (since card #158, flights are projected from whichever of today and the booked flights gives the most, so that a booking never lowers the estimate); and the badges use this estimate in place of the straight line, still `ON PACE` from 120%, so that a page never gives two answers. This replaces the plan of 2026-12-09, a graph in place of the pace table on a phone. Settled with Terry on 2026-12-16: PQP activity that comes once a year, such as starter PQP, counts in full from the start of the year and is left out of the monthly rate, which he marks on the row with a checkbox he named `Annual recurring`, entering the rows himself each January; flights and activity have separate rates; a rate is the last 12 months always divided by 12, however little history there is; a line with nothing to project is left out; and a met tier keeps its bar, which is full past 150% while the share under it stays the real one. An epic of its own, v1.04, after the burndown rate (Terry, 2026-12-14) |

## Status

RFC 2119 keywords; the capitals are load-bearing.

The SvelteKit app runs on a Worker whose root address redirects to `/pace` (307), with the D1 database's schema version
and the latest backup's date and time at the foot of every page, and the Worker checks the Cloudflare Access token on every request that reaches
SvelteKit. Static files and prerendered pages are served before that check, as the Development
section says. The configuration carries the remote D1 database's id and the Access application's
AUD tag, and every push to `main` migrates the remote database and deploys the Worker, behind
Access, to <https://statustracker.sixbuckssolutions.com>, its custom domain (card #91) and its only
address: its `workers.dev` route is off (card #94). The Worker's own cron backs up every table to a
private R2 bucket once a day, as "Backups" in the Development section says.

The airport table (card #41) is committed as `src/lib/airports-data.ts`: 4,134 airports worldwide with an IATA
code and scheduled service, from OurAirports' public-domain data, and `src/lib/airports.ts` looks a
code up and searches the table. The form and the API refuse an origin or destination that is not
in it (#44). The airport input (card #45), `src/lib/components/AirportInput.svelte`, suggests
airports from that table as a code is typed, and the add and edit pages use it for Origin and
Destination (#46).

The parser for United's activity CSV (card #43) is `src/lib/activity-csv.ts`, a pure function of the
file's text, for the browser, and the import page uses it. It was built against the documented
format and has been run over the real file on the host, which it read with no bad row. The real
format is a double-quoted header and double-quoted fields, `YYYY-MM-DD` dates and numbers with one
decimal place, and a format difference MUST be fixed in the parser's constants.
`node scripts/activity-counts.js <file>` runs it over a file and prints only counts, and `--types`
adds the file's Activity Type values, which MUST NOT be pasted anywhere.

The import page (card #47), `/flights/import`, linked from `/flights`, reads a chosen activity CSV
in the browser; the file is never uploaded. Before anything is saved it previews four groups with
counts: new flights; duplicates, which match a saved flight or an earlier row of the file on
departure date, flight number, origin and destination, each saying which; bad rows, each with its
line and reason, such as another airline, an airport not in the table or anything the flight rules
refuse; and non-flight activity that earns PQP, which is shown and not saved. A flight of a United
Express operating carrier in `src/lib/united-express.ts` (`OO`, `YV`, `YX`, `C5`, `G7` and `ZW`,
extended by PR) is read as `UA` with its flight number as written, and the preview says so. One Save
sends every new flight to the bulk import, with cabin, fare class, price and miles flown left blank,
then opens `/flights`. A 400 or 409 saves nothing and names the rows by line. Importing the same
file again saves nothing, because every flight shows as a duplicate. The logic is in
`src/lib/import-preview.ts` and `src/lib/import-client.ts`, which send the write through the shared
`src/lib/api-client.ts`. Card #55 changed what it does with activity, as the next paragraph says.

The import saves PQP activity (card #55). The preview now has five groups: new flights, duplicate
flights, new PQP activity, duplicate PQP activity and bad rows. A non-flight row that earns PQP is a
new PQP activity row with the file's date, description, PQP and PQF, and the parser refuses one
whose PQF is not 0 or 1. A non-flight row that earns a PQF and no PQP is a bad row, not other
activity, so that no PQF is dropped unseen. A flight of a carrier that is neither `UA` nor a
United Express carrier is a partner flight: it is a PQP activity row, new or a duplicate of a saved row, with the file's date,
PQP and PQF, and a description built from its carrier, flight number and route, such as
`ZZ 9998 NRT - CDG`, so that a later file that spaces the route differently gives the same
description. The preview says that a partner flight is not a flight operated by `UA` or
United Express, in a note beside the group that lists it, new or duplicate PQP activity and never
an empty group, and it is never saved as a flight. A partner flight that earns neither PQP nor PQF
is other activity, and one that earns a PQF and no PQP is a bad row, because an activity row's PQP
is never 0. Activity rows with the same date, trimmed description and PQP in tenths are copies of
one key; the PQF and the annual recurring mark are not compared. The page's load reads every saved activity row from the API's
`GET .../pqp-activity` in the browser (card #102), and gives the preview each row's id, date,
description and PQP in tenths for that check, oldest first: the API's list reversed, which the
contract makes exactly the order the server's 409 numbers a key's rows in. Save is offered when
anything is new, flights or activity, so importing a file whose flights are already saved saves its
activity, and importing it again saves nothing. `src/routes/flights/import/fictional-activity.csv`
is a fictional file with one new flight, one partner flight and one non-flight row, for checking
this on the deployed app.

The import saves every copy of a repeated activity row (card #64; Terry, 2026-12-10: "Save every
copy"), because United's file can hold two real purchases that look alike, and United counts both.
The rule, which `src/lib/import-preview.ts` and the import endpoint both apply:

- Activity rows of one file MUST NOT be treated as duplicates of each other. This holds for partner flights
  too, because they are activity rows.
- For each key, if the file holds n copies and m rows of the key are saved, the import MUST save
  max(n - m, 0) of them. The first min(n, m) copies, in the file's order, MUST be shown as
  duplicates, the j-th naming the key's j-th saved row, so a second import of the same file saves
  nothing.
- Each copy Save sends carries `savedCopies`, the m the preview counted. The server MUST refuse the
  whole import with its 409 when the database holds more rows of any key than its copies'
  `savedCopies`, and MUST make that check inside the one all-or-nothing D1 batch that saves the
  import, so that two imports of one file racing cannot save more than n copies: an import that
  succeeds leaves at most `savedCopies` + k = n rows of the key, and a second import from the same
  preview then finds more than its `savedCopies` and saves nothing.
- A flight keeps the earlier rule: one that repeats an earlier flight of the file is a duplicate,
  because one flight cannot be flown twice.

The import corrects a saved flight whose posted PQP or PQF differs from what was entered (card #66;
Terry, 2026-12-10, folding v0.07 into v0.06), because a booked flight's PQP is United's figure at
booking and what posts can differ. The preview has a sixth group, flights whose PQP or PQF changed,
between the new and the duplicate flights. The rule, which `src/lib/import-preview.ts` applies:

- A flight of the file that matches a saved flight on departure date, flight number, origin and
  destination MUST be a duplicate when a saved flight with that key has the same PQP and PQF, and
  otherwise MUST be a changed flight, shown with the saved and the posted PQP and PQF side by side.
  A changed flight corrects the first saved flight of its key, in the order the load gives, which
  is the order of the API's `GET .../flights`.
- A flight that repeats an earlier flight of the file MUST be a duplicate and MUST NOT be a changed
  flight. It names the saved flight when the first flight of its key is a duplicate of one, as
  before, and otherwise that flight's line.
- The page's load reads every saved flight from the API's `GET .../flights` in the browser (card
  #102), and gives the preview each one's PQP and PQF beside its key, in the API's order.
- Save is offered when anything is new or changed. It sends each changed flight as an update of its
  saved flight, with the saved values the preview saw, beside the new flights and activity, and the
  server saves all of them in the one all-or-nothing D1 batch. An update changes only the flight's
  PQP, its PQF and its `updated_at`, so a cabin, fare class, price or miles flown entered by hand
  stay.
- Importing the same file again saves nothing, because the corrected flights now match. A flight
  whose PQP or PQF was changed, or that was deleted, after the preview makes Save fail with a 409
  that names its line and saves nothing. An edit after the preview that leaves the PQP and PQF as
  they were does not stop the correction.

The preview's tables line up as the flight and activity lists do (card #130). RFC 2119 keywords; the
capitals are load-bearing. `src/lib/components/ListTable.svelte`, described with the activity list
below, draws five of the six, with its `fit`, so that each table is as wide as its columns and the
gaps between columns are equal. Date, Route, each PQF and Carrier in file are centred, a route on its
` to `; Line and each PQP are right-aligned in tabular figures, and Flight is right-aligned without
them; Description, Read as, Matches, Saved flight and Reason are left-aligned. There is no Year
column, because the rows are in the file's order. The table of bad rows is the page's own element,
because the scoped rules for its bar and its cross reach only a table the page draws, so it repeats
ListTable's rules, and `src/lib/components/list-colours.spec.ts` MUST fail when a declaration is added
to, changed in or lost from either side. When a table is wider than its box, a description, reason
or Read as wraps only if it is wider on one line than 11rem (176 pixels), and its column then keeps
at least that width; a shorter text stays on one line in a column of its own width. The gap after a
column whose text wraps can be wider, because a wrapped line ends short of the column. CSS alone
decides this, from the text's drawn width, and the page MUST NOT decide it by counting characters.
`e2e/import-tables.e2e.ts` previews the fictional `e2e/import-tables.csv` in WebKit, measures every
table at 402 and 1,280 pixels, and saves nothing.

The qualification-year thresholds (card #51) are in `src/lib/qualification-years.json`, with one
entry per activity year, as "The qualification-year thresholds" below says. It holds 2026 activity,
for status in 2027, and 2027 activity, for status in 2028, each from United's own page (card #53).
`src/lib/qualification-years.ts` checks it whenever it is imported, `vite.config.ts` included, and
holds the tiers, Silver then Gold. `src/lib/year-standing.ts` groups flights and PQP activity by
calendar year and works out each year's totals, with PQP in whole tenths, and its standing in each
tier: met or not, by which path, and by how much each threshold is exceeded or short. The years API
below uses them.

The years API (card #56) serves `GET /api/2026-12-21/years`, every activity year that has a flight,
a PQP activity row or an entry in the thresholds file, newest first, and `GET
/api/2026-12-21/years/<yyyy>` for one year, which gives a year exactly as the list does; both are read-only, so any other method is a 405 with
`Allow`, and a year that is not four digits, or has none of the three, is a 404. A year is
`{ "activityYear", "asOf", "thresholds", "totals", "tiers", "flownTiers", "pace", "flightCosts" }`; `pace`
and `flightCosts` are below. A booked flight is a
saved flight whose departure date is after today, and a flight dated today is flown; today is the
date in UTC on the Worker's clock, given as `asOf`, and an activity row is never booked, so one
dated after today counts as it is. No time zone is configured, so on a US evening, when UTC's date
is already tomorrow, a flight dated tomorrow counts as flown a few hours early; that moves it only
between the flown and booked totals and the flown standing, never the headline, which counts both.
v0.06's pace keeps this UTC date (Terry, 2026-12-10). `thresholds` is `{ statusYear, source, checked }` from the file,
or null when it has no entry for the year, and then `tiers` and `flownTiers` are empty. `totals`
gives `flown` and `booked` flights apart and `flights`, their sum, each
`{ pqp, pqf, flights, unitedFlights }`, then `activity` (`{ pqp, pqf, rows }`), and the two sums the
standings compare, `all` and `flownAndActivity` (`{ pqp, pqf, unitedFlights }`). `tiers` is the
headline standing in each tier, which counts flown and booked flights together, as Terry counts
them, and `flownTiers` the standing on flown flights and activity alone; each tier is
`{ tier, name, met, path, pqp, combined, unitedFlights }`, each margin `{ required, difference,
met }`, where `difference` is the total less the threshold. PQP is a JSON number of PQP, as the PQP
activity resource gives it, converted from exact tenths. `src/lib/server/years.ts` reads the rows
and calls `yearReport` and `yearReports` in `src/lib/year-standing.ts`, and the years page below reads the API that serves it.
For one year it reads that year's activity and that of the last 12 months, whatever year it falls in,
because the pace projects from it, and every flight of every year, because the trips below come from all
of them. Only the year's own rows count in its totals and tiers. Reading every flight costs no more rows
read than reading some dates did, because the table has no index on the date.

The estimate (card #148) is `yearEstimate` in `src/lib/estimate.ts`, a pure function that gives a
year's PQP at its December 31: the year's current total, `totals.all`, plus what the last 12 months
project for flights and for activity. The last 12 months are the dates after the same day a year before
today, through today, in whatever year they fall. The flight rate is a twelfth of the PQP of their
flights a month, and the activity rate a twelfth of the PQP of their activity rows that are not marked
annual recurring, however little history there is. In a year that has a row for United's Economy Plus
subscription, on any of its dates, the activity rate leaves out Economy Plus seat purchases as well
(card #159), because such a year does not buy seats one at a time; any other activity stays in it.
Activity is projected from today to December 31. A year that has not begun is projected from its own
January 1 at the earliest, at the rates of the months before today.

Booking a flight never lowers the estimate (Terry, 2026-12-17: "Never lower it"; card #158). Flights are
projected from one of several dates: today, or the start of a year that has not begun, and each later date
in the year that has a flight. A date's value is the PQP of the year's flights through it, plus the flight rate over the days after it. The flights
after it are left out, so that no day counts twice. The flights' part of the estimate is the highest of
these values and of the PQP of all the year's flights, flown and booked. The projected flight line is that
highest value less the PQP of all the year's flights, so the list on `/years` adds up. For example, with
6,000 PQP from flights in the last 12 months and nothing booked, June 30 projects 3,024 PQP over the 184 of
365 days left. A 200 PQP flight then booked for December 1 leaves the estimate the same, with 200 booked
and 2,824 projected.

The months remaining are the days left over 365 or 366, times 12. For flights they are counted from the
date that gave the highest value, and from the latest one when two are level. A line with nothing to
project is null: its rate is zero or less, no time is left, its amount rounds down to 0 PQP, or its months
round down to 0.0. The flight line is also null when no date's value is above the PQP of all the year's flights.

The pace (card #65) is `yearPace` in `src/lib/pace.ts`, a pure function of one year's report, the
rows that the estimate is made from, and the year's standing at the end of each date that has a row,
which `yearReport` gives as the report's `pace`. It holds the estimate and each tier's badge, margin
and bar, and since card #152 the estimate takes the place of a straight line from January 1.
It is null for a year with no thresholds, a year whose December 31 is before today, and a year not
yet started with no flight in it. Silver and Gold are each paced against their PQP-only threshold.
A tier is `met` when its headline standing is met by either
path, `pqpReached` when its PQP is reached but its United-operated flights are short, `noPqp` when the
estimate is 0 PQP or less, and otherwise `projected`, so a year that has just begun is projected
from the months before it. A projected tier has the burndown rate (card #136), the estimate over the
threshold, as `rateHundredths`, a whole number of hundredths, and is on pace only at 1.20 or more
(Terry, 2026-12-10). A rate of 1.00 lands exactly on the threshold on December 31. A met tier has the
date it was met, `metDate` (card #141): the first date from which the year's rows up to and including
that date meet the tier by any path, its United-operated flights included, and go on meeting it on
every later date, so that a negative activity row that undoes a tier moves the date. Rows of one date
count together, and the date is after today when a booked flight meets the tier. Each tier with an
estimate above zero has a margin in whole percents, `marginPercent`. For a tier that is met it is
the PQP over the lowest PQP threshold above zero among the paths reached, less 100% (card #144). For a
tier with its PQP reached it is the estimate over that threshold, less 100%, which is the PQP when there
is nothing to project, so that its margin agrees with its bar (card #161). A path with a PQF is reached
only with both its PQP and its PQF, and the United-operated flights take no part in the threshold. So
with thresholds of 6,000 PQP, or 5,000 PQP and 15 PQF, a met year with 7,500 PQP and 15 PQF has a
margin of 50, though its `path` is `pqp`, and one with 14 PQF has 25. For a projected tier it is the
rate's hundredths less 100. The combined PQP and PQF path is never projected: it counts only toward
`met` and that margin, and United-operated flights are counted, not paced. Each tier also has the
figures of its bar: the threshold that its margin is over, which is the PQP-only one for a tier that is
not met or reached, the Safe PQP, which is 120% of it rounded up to a whole PQP, and the shares of it
that the year's current total and its estimate are. Each other
rounding leans toward behind: a projected amount rounds down to a whole PQP, its months to a tenth, the
rate to a whole hundredth, and a share and a margin to a whole percent, so that 84.9% of a threshold is
−16. All of it is integer arithmetic on
tenths, so a projection exactly at 120% is exact.

A tier that is projected, on pace or not, and one with no PQP also have what is still to book to cover the
Safe PQP, `toBook` (Terry, 2026-12-17; cards #163 and #166). A tier on pace has it too because its estimate
counts the usual flying of the months with no booking, so most of its year can still be to book ("Show it
there too"). The PQP to book is the Safe PQP, less the year's current total, less the projected activity
line. The projected flight line takes no part, because the trips are all those still to book. So flights of
that much PQP on any dates of the year put the tier on pace today, or past it, and leave it nothing to book.
The trips in each cabin are that PQP over the typical PQP of a past trip in it, rounded up, and the PQP to
show rounds up to a whole PQP. For example, 2,537.4 PQP to book shows as 2,538 PQP, or 4 trips of 710 PQP.
`toBook` is null when the PQP to book is zero or less, for a tier that is met, for one with its PQP reached,
which needs flights and not PQP, for one with no bar, and where no cabin has a past trip. Gold has it
even where the pages say `IMPOSSIBLE`, because only the pages judge that.

In the years API, `pace` is null or `{ "estimate", "tiers", "range", "whatIfs" }`. `estimate` is
`{ "current", "flights", "activity", "yearEnd" }`: `current` is the headline PQP, `flights` and
`activity` are each `{ "pqp", "months" }`, a whole PQP and a number of months with at most one decimal
place, or null when there is nothing to project, and `yearEnd` is exactly the sum of the others. Each
tier, Silver then Gold, is
`{ "tier", "name", "state", "metDate", "marginPercent", "projection", "bar", "toBook", "chancePercent" }`: `state` is one of the
four above, `metDate` is `YYYY-MM-DD` for a met tier and null for any other, `marginPercent` is an
integer, null for `noPqp` and over a threshold of zero, which has no share, and `projection` is
null unless `state` is `projected`, when it is `{ "rate", "onPace" }`.
`rate` is the burndown rate, a JSON number with at most two decimal places, such as `1.1` or `0.55`,
which `src/lib/years-reads.ts` turns back into exact hundredths, or null over a threshold of zero. No page shows it as a number:
the pages show those hundredths only as the percentage in `FLY MORE`'s line.
`bar` is `{ "threshold", "safe", "flownOrBookedPercent", "projectedPercent" }`, or null for a tier with
no threshold above zero. `projectedPercent` is the whole estimate's share, what is flown or booked
included, and is null when both `flights` and `activity` are.
`toBook` is null or `{ "pqp", "cabins" }`: a whole PQP, and a list of at least one
`{ "cabin", "trips", "typicalPqp", "cost" }`, any one of which is enough, such as
`{ "cabin": "first", "trips": 4, "typicalPqp": 710, "cost": 3550 }`. The cabins are `premium_economy`, `premium_plus`,
`first` and `business`, in that order, without one that has no past trip. `cost` is what the trips cost in
whole dollars (card #183): their PQP, `trips` times `typicalPqp`, over the PQP per dollar of every flight
of every year in that cabin, flown and booked, estimates counted, rounded up to the next $10, from
`tripsCost` in `src/lib/flight-costs.ts`. It is taken from all of the history, as the typical PQP is, and
never from one year's flights, and it is null where the cabin has no flight with a price, real or
estimated, or none with PQP. It names no airport and no date.
`chancePercent`, `range` and `whatIfs` are the year's simulation (card #172), from `simulatedReport` in
`src/lib/simulate.ts`, whose header holds every rule of the runs. `chancePercent` is the share of the runs
whose PQP at December 31 reaches the tier's PQP-only threshold, the one its badge is measured over, a whole
number from 0 to 100 rounded down. It is null for a tier that is met or has its PQP reached, over a
threshold of zero, in a year that has nothing to project, which is one whose `estimate` has neither
`flights` nor `activity`, as on its December 31, and in a year with no history to draw from. `range` is
`{ "low", "high" }`, the 10th and the 90th percentiles of the runs' PQP at December 31, each rounded down to
a whole 100 PQP, such as `{ "low": 6900, "high": 8100 }`, or null in a year with no history. On December 31
both are the year's PQP, rounded down. `whatIfs` is a list of `{ "cabin", "tiers" }`, one for each cabin of
the typical trips, in the order of `toBook`'s cabins, and `tiers` is `{ "tier", "chancePercent" }` for each
tier of the pace, in its order: the tier's chance with one more typical trip in that cabin, null where the
tier's own `chancePercent` is null, and never below it. `whatIfs` is an empty list where no cabin has a past
trip, and null where every `chancePercent` is null for want of something to project or of history. None
of the three names a trip, an airport or a date. The chance does not change a badge, `Safe` or anything
else in the pace. `src/lib/years-reads.ts` checks each of these rules, and not how the runs are drawn. The
years API runs the simulation in the Worker, `SIMULATION_RUNS` times, 10,000, for each year with a pace,
and both reads give the same figures, because each reads every flight and activity row and simulates from
the same today. Measured on the agentspace host with fictional rows of 1,495 flights over 15 years, the
simulation added about 11 ms to a read of all years in workerd, against the Workers Paid plan's 30
seconds of CPU time a request; `src/lib/simulate.ts` records the measurements beside the constant.
A tier's path, its threshold and its
United-operated flights are in the year's `tiers`, and the day the pace was worked out is `asOf`. A page
SHOULD show these as they are rather than
recompute them. `src/lib/years-reads.ts` refuses a pace whose parts do not agree with each other or
with the year's totals and tiers, so that no page shows a badge, a line and a bar that differ. It cannot
check a typical PQP, or that a null `toBook` of a tier with something to book is for want of a past trip,
but it refuses a year whose tiers do not agree on the typical trips. The years page lists `toBook` under the bar
of a `FLY MORE` or an `ON PACE` tier, as below.

A year's `flightCosts` (card #183) is `{ "all", "cabins" }`, the flight ratios of the year's flights,
from `costedReport` in `src/lib/year-costs.ts`, which takes every figure from `src/lib/flight-costs.ts`,
on each flight's price and its flown miles from its airports. A year's flights are those that count
toward it, flown and booked, as its PQP counts them, so `all` counts as many flights as `totals.flights`.
`all` is a row of every flight of the year, and `cabins` one row for each cabin with a flight with a
price, real or estimated, as `{ "cabin", ...row }`, in the order of `toBook`'s cabins, so economy is never
one, and a flight with no cabin is in `all` alone. A row is
`{ "pqpPerDollarHundredths", "centsPerMile", "pqpPerFlight", "flights", "priced", "estimated" }`, every
value a whole number in the unit its name gives, for the page to format: PQP per dollar in hundredths,
rounded down, such as `121` for 1.21, over the flights with a real price; dollars per mile in whole cents,
rounded up, over the flights with a price, real or estimated, and flown miles; whole PQP per flight,
rounded down, over every flight of the row, priced or not; and the counts of every flight, of those with
a real price and of those with an estimate. A figure with nothing behind it is null, never zero: PQP per
dollar with no real price, dollars per mile with no price or no miles, and PQP per flight with no
flight. A year with no flight has a row of nulls and zeros and no cabin. A price of zero counts as no
price. Neither field names a flight, an airport or a date, and both reads give the same figures, because
each works the history's totals by cabin out once, from the flights it already reads.
`src/lib/years-reads.ts` checks them with its own copy of the rules, as far as the JSON shows them: that
`all` covers the year's flights at their PQP per flight, that each figure is null exactly where nothing
is behind it, that the cabins are in order, each once with a price, and cover no more flights than `all`,
and that each `cost` is null or a whole $10 above zero, and that the tiers that book trips in a cabin
cost them at one price per trip. It refuses a year without `flightCosts`.

The trips (card #162) are `typicalTrips` in `src/lib/trips.ts`, a pure function that takes today and
every flight, flown and booked, and gives the typical PQP of a past trip in Economy Plus, Premium Plus,
First and Polaris, in that order. A trip runs from leaving home to reaching home, and home is the airport that the
most flights leave from. A flight that leaves from another airport than the last one reached, more than
21 days after it, starts a new trip too. Flights have no time, so those of one date are put in the order
with the fewest breaks between them. A trip counts when all of its flights are dated today or earlier, at
least one has a cabin and it has PQP, and it counts as the best cabin on any of its flights, from
the least, Economy, Economy Plus, Premium Plus, First and Polaris (card #168). The typical PQP is the median, rounded down to a whole PQP. A cabin with no past
trip is left out, and economy is never given (Terry, 2026-12-17). The file's header holds every rule and
tie-break. The years API works them out once for an answer, for the pace's `toBook` above.

The years page (card #57) is `/years/<yyyy>`, such as `/years/2027` for the activity year 2027 (Terry,
2026-12-17, card #160), linked as Years in the main navigation, and shows one year
at a time, such as `2027 Status (2026 Activity)`, chosen by a select labelled `Year`
(card #128). Only the select says the year to the eye, at every width: the year's heading is in the page
for a screen reader and visually hidden, and the year has no tab and no navy rule, so its text starts at
the select's left edge (Terry, 2026-12-15, card #145: "Dropdown is only version we need as we don't
show multiple years at a time now"). It is drawn in the browser from
`GET /api/2026-12-21/years`: its universal load,
`src/routes/years/[[year]]/+page.ts`, reads the list
through `readJson` and turns each year back into a `YearReport` with `parseYearReports` in
`src/lib/years-reads.ts`, which converts every PQP from the API's number of PQP back to exact tenths
with `Math.round(pqp * 10)`, so the page shows what it showed when it was drawn on the Worker. The
day it counts as today is each year's `asOf`, never the browser's clock. The page is not prerendered, exports no `actions` and so answers a `POST` with 405, which
`scripts/check-pages-405.js` checks. The select's options are the years' headings, newest first,
and it shows even when there is one year. **`/years` goes to the current year's address**:
the year of today's date, the reports' `asOf`, when the page has it, and otherwise the newest. So does
an address whose year the page does not have, or whose last part is not four digits, such as
`/years/abcd`, with no error. One route, `src/routes/years/[[year]]`, serves both addresses, and its
load reads neither the address nor its parameter, so the years are read once, whichever way the page
gets to its year. **An old address, `/years?year=2027`, is not found**, and neither is any other
address of the page with a `year` in its query (Terry, 2026-12-17: "I don't have any bookmarks so 404
the old format"). `src/hooks.ts` sends it to a path that no route has, so the Worker answers 404, the page
shows `Error 404`, and no years are read. A choice shows that year at once
from the years already loaded and puts its address in the address bar, so that a reload, a link
and a return by the back button keep it. Both the move from `/years` and a choice write the address
with SvelteKit's shallow `replaceState`, which runs no
load, so the API is not read again, runs no navigation hook, so the new-version notice cannot turn
either into a full page load, keeps the focus and the scroll, and adds no history entry, so the
back button leaves the page. The navigation's Years link is marked as the current page at each of
these addresses, and replaces the history entry there too. After a choice a polite live region says the new year's heading for a screen
reader. `e2e/years-select.e2e.ts` checks all of this in WebKit with the phone guard, counting the
API reads. With enlarged text the closed select wraps its label rather than cut it, up to 200% at 402
and 320 pixels, which the same test checks by the label's pixels (card #151). Each year shows its PQP as a
short sum (Terry, 2026-12-15, cards #143 and #151): `PQP Earned/Booked` on a line of its own, and
indented under it `Flights:`, `Activity:` and `Total:`, with the right
edges of the three numbers level and the numbers in tabular figures, so that their digits line up (card
#146). Its PQF, only where a tier has a combined path, and its United-operated flights are rows of
their own after it, above the rule over Silver (card #147). Between them and that rule, in a year whose
pace has anything to project, is a second sum in the same form (card #154): `Projected PQP`, and under it
`Current total as of 2097-06-16:`, `Projected flight PQP with 3.5 months remaining:`, `Projected
activity PQP with 6.5 months remaining:` and, under a rule, `Estimated PQP by Dec 31:`. It comes after
everything that is flown or booked and next to the tiers, because their badges come from it. Every
figure is the pace's `estimate`, described above, and the page works none out. A line that the estimate
gives as null is left out, and with both null, or with no pace, so is the whole list. Under them,
each of Silver and Gold has a
heading. In a year with a pace it is the pace page's, below: the tier's name, its badge and a met
tier's date, with the badge's line under the heading. It comes from the year's pace by
`reportTierStatus` in `src/lib/pace-display.ts` and is drawn by the same component. Under the badge and
its line, on a phone too, is the tier's bar (Terry, 2026-12-15, card #155), `PaceBar.svelte` in
`src/lib/components/`: the share flown or booked, the projection stacked on it, marks at the tier's threshold
and at `Safe`, and a key with the two shares. It is the pace's `bar` as it is, so the page works out no
figure, and a tier met by its combined path is drawn over that path's PQP. `reportTierBar`, beside
`reportTierStatus`, leaves it out where the badge is `IMPOSSIBLE`, though the pace gives a bar there too, and
there is none where the pace's is null. It is at most 40rem wide, and on a computer it comes before the
tier's detail. Between the two, under a tier whose badge is `FLY MORE`, a computer shows what is still to
book to reach `Safe` (Terry, 2026-12-17, card #164), in the form of the sum: `Book 2,538 PQP more to
reach Safe, any one of:`, and indented under it a row for each cabin, such as `First: 4 trips, typically 710
PQP each` or, for one, `Polaris: 1 trip, typically 2,600 PQP`. With one cabin only, the heading ends at `to reach
Safe:`. Under a tier whose badge is `ON PACE` it shows the same list with the word `stay`, `Book 2,538 PQP
more to stay Safe, any one of:`, until what is flown or booked and the projected activity cover `Safe` (Terry,
2026-12-17: "Show it there too"; card #166). The cabins have the names that every page shows,
`Economy Plus`, `Premium Plus`, `First` and `Polaris`, and a cabin with no past trip has no row, as
Premium Plus has none until Terry has flown it. Every figure is the pace's `toBook`, described above, and the page works none out. `reportTierToBook`,
beside `reportTierBar`, decides from the badge whether there is a list and which word it has, so an
`IMPOSSIBLE` Gold has no list though the pace gives it one. There is none where the pace's is null, as it is for
a `MET` tier and for one that reads `ON PACE` because its PQP is reached. A finished year
and any other year with no pace have no badge, and the heading is a verdict in words, `Silver: met by
PQP alone`, `Silver: met by PQP and PQF` or `Silver: not met`. Under the heading is the tier's detail,
its PQP against its threshold in the form of the sum: `PQP alone`, and indented under it `Needed:
6,000` and `Earned: 7,500 (125%, 1,500 PQP over)`. The share is of the PQP needed, a whole percent
rounded down, so a tier that is short never reads 100%: it reads `(62%, 4,500 PQP low)`, and a tier
exactly at its threshold `(100%, exactly met)`. Over a threshold of zero, and for a PQP below zero,
there is no share. A tier with a combined path has a second list under that one, `PQP with PQF`, with
the same words after its PQP and after its PQF: `Needed: 5,000 PQP and 15 PQF`, and `Earned: 4,500 PQP
(90%, 500 PQP low) and 12 PQF (80%, 3 PQF low)`. In the detail only an amount of PQP can be below zero, with
the minus sign U+2212, and no percentage is. The bar's shares can be below zero too, with the same sign: in
a year whose total is, its key reads, for example, `Flown or booked: −5%`. In a year whose thresholds have no combined path there is no
other path, so nothing says `alone`: the verdict is `Silver: met`, and the detail is headed `PQP`.
The United-operated flights are said once (Terry, 2026-12-16: "Move united operated flights above
silver. that's part of "where you stand now""; card #147), as a row of check marks after the label
`United-operated flights:` (Terry, 2026-12-10: "four gray checks marks that turn green as they get
hit"), from `reportFlightRows` in `src/lib/pace-display.ts`, one for each flight the minimum asks for, so four
for Silver and Gold today, every check met once the minimum is, and nothing said of any flights past
it. A met check is a white check on a filled dark green square (`#1b5e20`, 7.87:1 against the white
check and the white page) and a check not yet met is a gray check in a gray outlined square
(`#595959`, 7.00:1 against the white page), so that the two differ in shape and not only in colour.
Under forced colours (`forced-colors: active`) they are drawn in the system colours `CanvasText` and
`Canvas`, still filled against outlined. They are inline SVG and not an emoji, because an emoji's
colours cannot be checked for contrast, and the row is one image to a screen reader, `United-operated
flights: 3 of 4` or, with every check met, `United-operated flights: 4 of 4, met`, which says `4 of
4` even for a count over four. A row for each tier follows when their minimums or counts differ,
labelled `United-operated flights, Silver`, and a tier whose minimum is zero has no row. The rows are
`FlightChecks.svelte` in `src/lib/components/`. A year with no checks, because it has no entry in the thresholds file or every
minimum in it is zero, shows the flights as a count in the same place, `United-operated flights: 3`.
A year with no entry shows its totals and says that it has no thresholds and no standing.
PQP has thousands separators and a decimal place only when it has one. The headline counts booked
flights, as Terry counts them; a year with a booked flight says after the number how much of its
flights' PQP, how much of its PQF and, where the flights are a count, how many of them are booked,
such as `of which 2,300 is booked`, in a place apart, so that the words do not move the number. It
also gives the standing without them as one more heading, `Without booked flights: 812.5 PQP`, with a line for each
tier, such as `Silver: not met (PQP alone short by 187.5)`, or `PQP short by 187.5` where the year has
no combined path. The page
says which day it counted as today, in UTC, at the top, above the select, and the projected PQP names
that day again as the date of its current total. Below 1024 CSS pixels
the page leaves out what is for planning on a computer (Terry, 2026-12-15, cards #141 and #143): the
words that say how much is booked, the projected PQP, what is to book for a tier, each tier's detail, the
United-operated flights' checks or count, the whole part without the booked flights,
and the words at the top that name that part. Each has the class `computer-only`, which one media
query hides from the eye and from a screen reader. It is plain definition lists with no
table, so that it does not scroll sideways on a phone, and it does not load the airport table, which
`src/lib/airport-table-loading.spec.ts` checks. The wording is in `src/lib/years-display.ts`.

The pace page (card #67) is `/pace`, linked as Pace first in the main navigation, and the root
address opens it with a 307 redirect. Under 1024 pixels, a phone, the main navigation links only Pace
and Years and hides Flights, Activity and Export from the eye, the keyboard and a screen reader, so
that no link on a phone leads to a computer page (card #189; Terry, 2026-12-18: "Phone is a funnel to
PC"); `e2e/phone-header.e2e.ts` checks it. It shows each year's pace, from the year report's `pace`
described above, as it is and not worked out again, one section for each year that has one, the
earliest year first, under its heading on a navy tab, such as `2028 Status (2027 Activity)`; with
no year to pace it says so. Each section is its heading and two tiers, Silver and
Gold, and nothing else, at every width (card #141). A tier is its name, a badge, and at most one
short line under them:

| Case | Badge | Beside the badge, or under it |
|---|---|---|
| Met, by any path | `MET` | `as of 2097-09-14` beside the badge, and `Safety margin: 25%` under it, from the PQP flown or booked |
| Projected, with an estimate of 120% of the required PQP or more | `ON PACE` | `Projected safety margin: 25%`, from the estimate |
| Projected, under 120% | `FLY MORE` | `Projected: 85% of required PQP`, or `Projected: 110% of required PQP` from 100% up, with no sign |
| PQP reached, United-operated flights short | `ON PACE` | `Projected safety margin: 25%`, from the estimate, or from the PQP it has where there is nothing to project |
| No PQP, and none projected | `FLY MORE` | Nothing |
| Gold, unless it is met, its PQP is reached or its rate is 1.00 or more | `IMPOSSIBLE` | Nothing |

Only Gold is ever `IMPOSSIBLE`, by `IMPOSSIBLE_TIER` in `src/lib/pace-display.ts`, and it replaces
whatever Gold would otherwise show. The page does not say that flights are short, and shows no rate,
no date line and no flights. The date and the margin are the API's `metDate` and `marginPercent`, the
share in `FLY MORE`'s line is its `rate` in hundredths, already rounded down (card #142), and
where a tier has no line nothing stands in its place. `TierStatus.svelte` in `src/lib/components/`
draws the badge and the line on both pages, as text, with the badge's words in normal case for a
screen reader and capitals by CSS. `MET` and `ON PACE` are white on green, `FLY MORE` navy on signal
yellow and `IMPOSSIBLE` light gray on dark gray (`#d3d8e0` on `#363d48`, 7.65:1), the same in both
schemes. From 1024 pixels the years sit two to a row, with each tier's badge and its line in rows
that both years share, so that a tier with no line leaves its row empty. The page is drawn in the
browser from the same `GET /api/2026-12-21/years`: its universal load, `src/routes/pace/+page.ts`,
reads the list as the years page does and keeps the years with a pace, earliest first, with
`pacedYears` in `src/lib/pace-display.ts`. The page is not prerendered, exports no `actions` and so answers a `POST` with
405, which `scripts/check-pages-405.js` checks. It is plain paragraphs with no table, so that it
does not scroll sideways on a phone, and it does not load the airport table, which
`src/lib/airport-table-loading.spec.ts` checks. The wording is in `src/lib/pace-display.ts`.

v0.01, Skeleton and sign-in, was demonstrated on 2026-12-09: Terry signed in with Google and
the deployed page showed schema version 1.

v0.02, Flights, was approved by Terry on 2026-12-09, after he checked every story on the deployed app. v0.03, History import, started on 2026-12-09, with its stories on the board as #41 to #48 and #49; Terry imported his real history on the deployed app and approved the epic on 2026-12-10. v0.04, Flown miles, moved after v1.0 on 2026-12-10. v0.05, Qualification years, ran on 2026-12-10 as #50 to #58, #21, #59 to #61 and #64; Terry's check on the deployed app matched his MileagePlus account, and he approved the epic the same day. v0.06, Pace and projection, ran on 2026-12-10 as #65 to #70; Terry's check (#68) passed on the deployed app, and he approved the epic the same day. v0.07, Booked flights, was folded into v0.06. v0.08, Export and polish, started on 2026-12-11, with its stories on the board as #62, #71 and #72 to #80. Terry approved it on 2026-12-12, after his check (#80) passed; [docs/handoff-v0.08.md](docs/handoff-v0.08.md) records the state. v1.0, Production, ran on 2026-12-12 and 2026-12-13 as #89, #82, #90 to #95: the app moved to <https://statustracker.sixbuckssolutions.com>, its `workers.dev` route went off, and Access covers the custom domain alone. Terry's phone demo (#95) passed, and he approved the epic on 2026-12-13; [docs/handoff-v1.0.md](docs/handoff-v1.0.md) records the state. v1.1, Single-page app, ran as #96 to #107, and Terry approved it on 2026-12-14. v1.02, Visual design, ran on 2026-12-14 and 2026-12-15 as #112 to #132, and Terry approved it on 2026-12-15; [docs/handoff-v1.03.md](docs/handoff-v1.03.md) records the state. v1.03, Burndown rate, ran on 2026-12-15 and 2026-12-16 as #133 to #138 and #141 to #147, and Terry approved it on 2026-12-16; [docs/handoff-v1.04.md](docs/handoff-v1.04.md) records the state. v1.04, Pace graph, started on 2026-12-16, with its stories on the board as #140 and #148 to #156. Terry's demo, #156, passed on 2026-12-17, with two stories he asked for there, #159 and #160, and he approved the epic that day. v1.05, Pace insight, started on 2026-12-17, with its stories on the board as #157, #158 and #161 to #165. Terry's demo, #165, passed the same day, with four stories he asked for there, #166 to #169: the list under `ON PACE`, the cabins' names Economy Plus and Polaris, a Premium Plus cabin, and the move to TypeScript 7.1. He approved the epic that day. #170, in Blocked under v1.06, brings ESLint's type-aware rules back to `.svelte` files once `typescript-eslint` accepts TypeScript 7. The restore drill then restored that day's backup, the first at schema version 8, with matching checksums. [docs/handoff-v1.05.md](docs/handoff-v1.05.md) records the state. v1.06, Confidence and what-ifs, started on 2026-12-17, with its stories on the board as #171 to #174: the simulation of the rest of the year (#171), the years API at date `2026-12-20` (#172) and `/years` on a computer (#173) are merged and deployed. Terry's demo, #174, passed on 2026-12-18, with two stories he asked for there, #175 and #176: the likely range never shows a figure below the current total, and the typical PQP of the trips to book lines up down the list. He approved the epic that day; [docs/handoff-v1.06.md](docs/handoff-v1.06.md) records the state. v1.07, Flight costs, started on 2026-12-18, with its stories on the board as #177 to #187. Terry's demo, #187, passed the same day, with one story he asked for there, #188: the flight list's Ticket cell reads its number of flights, and that column alone has narrower padding, so that the list fits a 1,280-pixel window. He approved the epic that day; [docs/handoff-v1.08.md](docs/handoff-v1.08.md) records the state. v1.05, Pace insight, started on 2026-12-17, with its stories on the board as #157, #158 and #161 to #165. Migration `0002` adds the `flights` table at schema
version 2, and the app lists flights at `/flights`, adds them at `/flights/new`, edits them at
`/flights/<uuid>`, and deletes them only from the list, through a confirmation dialog. Every write goes
through the JSON API below, and JavaScript is required. A flight's id is a lower-case UUIDv4 (migration `0004`, schema
version 4, added 2026-12-09), and a route answers 404 to any other id, an old integer one included.
Migration `0005`, at schema version 5, rebuilds the table with the UUID as its primary key and no
integer id, and makes the cabin, fare class and price nullable. The list and the edit page show an
unknown one as blank, and the form can leave each blank: the cabin's blank choice is "Not known",
and a blank price is saved as null.

Migration `0006`, at schema version 6 (card #50), adds the `pqp_activity` table for PQP that does
not come from a United flight, such as a purchase, card spend, starter PQP or a partner flight: a
UUIDv4 key, the date United posted it, a description, the PQP and the PQF. PQP is stored as a whole
number of tenths, `pqp_tenths`, so that 12.5 PQP is 125 and a sum is exact; it MAY be negative and
MUST NOT be 0. The PQF is 0 or 1, and 1 only for a partner flight that earned one. The rules for a
row are in `src/lib/pqp-activity-rules.ts`, with the conversions to and from tenths, and
`src/lib/server/pqp-activity.ts` lists, reads, adds, edits and deletes rows and saves an import's
rows all or nothing, in a D1 batch that MAY hold the import's flights too. The API's PQP activity
resources below use it (card #52), and so do the PQP activity pages below (card #54).

Migration `0008`, at schema version 8 (card #149), adds `annual_recurring` to that table, 0 or 1 and
0 by default: the mark, which Terry named annual recurring, on a row whose PQP comes once a year,
such as starter PQP. A marked row's PQP counts in full, so the mark MUST NOT change any total or
standing; v1.04's monthly rate leaves those rows out. Terry sets and clears it with a checkbox on
the PQP activity form, described below. A row that the import page adds is not marked, because
United's file says nothing of it, and an import never changes a saved row's mark. The migration adds
the column in place, so every row keeps its rowid, and the code of v1.03, which names the columns it
reads and writes, keeps working against it.

Migration `0009`, at schema version 9 (card #168), rebuilds the `flights` table so that its cabin CHECK
accepts `premium_plus`, for United's Premium Plus. Every other column, CHECK and default is as migration
`0005` made it, and every row is copied with its values, its timestamps and its rowid, so that the
flight list keeps its order. No saved flight changes its cabin. The code of v1.05, which names the
columns it reads and writes and never writes `premium_plus`, keeps working against it.

Migration `0010`, at schema version 10 (card #178), adds the `tickets` table and a nullable `ticket_id`
on `flights`, in place, so every row keeps its values and its rowid and every flight saved before it is
on no ticket. A ticket is one base airfare in whole US cents above zero, `airfare_cents`, with a UUIDv4
id made as a flight's is and its `created_at` and `updated_at`; a flight sits on at most one ticket, and
`ticket_id` has an index. `ticket_id` has no foreign key, because the restore of a backup writes the
tables in the order of their names, flights before tickets, so the code that deletes a ticket MUST clear
its flights' `ticket_id` in the same D1 batch, and a read treats a `ticket_id` with no saved ticket as no
ticket. `splitAirfare` in `src/lib/ticket-split.ts` splits a ticket's airfare across its flights in
proportion to their PQP, each share rounded down to the cent and the cents left over on the last flight
by date, then by flight number, then by id, so that the parts add up to the airfare exactly; a flight
with zero PQP gets nothing, so the leftover goes on the last flight that has PQP, and a ticket whose
flights all have zero PQP is split evenly. The split is worked out on every read and is never stored, so
a PQP that the import corrects re-splits its ticket, and a flight on a ticket keeps a null `price_cents`.
`flightPrices` in the same file gives each flight its price: its share of its ticket; else its typed
price in US dollars, a price in another currency counting as none; else an estimate of its PQP in
dollars, 100 cents a PQP, marked as one; or none at zero PQP. A typed price of zero counts as no price,
so it is estimated too (card #181). The server's reads of flights in
`src/lib/server/flights.ts` and `src/lib/server/years.ts` give each flight that price, with every other
flight of its ticket read alongside it, and the API's JSON shows it, as the tickets resource below says.
The code of v1.06, which names the columns it reads and writes, keeps working against this schema and
leaves a flight's `ticket_id` as it is.

Migration `0011`, at schema version 11 (card #181), rebuilds the `idempotency_keys` table so that its
`resource` also accepts `tickets`, for the `Idempotency-Key` of a ticket's add. SQLite cannot change a
CHECK in place, so the table is made again, as migration 0009 made `flights` again, with every other
column, NOT NULL and CHECK as migration 0007 made them, and every key is copied with its values, so a
retry of an add made before it is still answered from its key. The code deployed before it, which
writes only `flights` and `pqp-activity`, keeps working against it.

The PQP activity pages (card #54) list, add, edit and delete the rows of that table, for PQP that
the activity file does not hold, or not yet, such as starter PQP (Terry, 2026-12-10). `/activity`
lists every row newest date first with its date, description, PQP, PQF and annual recurring mark,
`/activity/new` adds one, `/activity/<uuid>` edits one, and a row is deleted only from the list,
through a confirmation dialog, as a flight is. The main navigation has an Activity link beside
Flights. The pages follow the flight pages in every way that matters: each write is a `fetch` to the
PQP activity resources of the JSON API, with no form action, so a `POST` to any of them is answered
with 405, which `scripts/check-pages-405.js` checks; a 400 shows each field's message beside the
field and keeps what was typed; a network failure, a 404, a 413, a 415, a 5xx, a redirect to a login
or any other unexpected answer shows a message; and the submit button and the dialog's buttons are
disabled while a request is in flight. The PQP is typed in PQP, such as `250`, `1,250.5` or `-12.5`,
with at most one decimal place and not 0, and the form turns the PQF checkbox into 0 or 1. The
form's `Annual recurring` checkbox (card #153; Terry named it, 2026-12-16) is off for a new row and
shows the saved mark on an edit, with a line of help that says what the mark does. It is the form's
one control for the mark: every save sends it as `true` or `false`, so clearing the box clears the
mark, and an edit that changes only the box leaves every other field as it was. Each of the form's
two checkboxes sits in its label, which is as tall as a text field and can be pressed anywhere.
`e2e/activity-annual.e2e.ts` checks the box in WebKit, from the list to the request a save sends,
against answers it makes up. The list shows PQP with thousands separators, a decimal place only when
it has one and a minus sign for a negative value, and the PQF and the mark, in the column `Annual`,
as Yes or No. `Annual` is drawn only at 64rem and wider, as the detail of `/years` is, so that the
list scrolls no further sideways on a phone than it did without it (card #153); the edit page shows
the mark at every width. In a number column, on this list, the flight list and the import preview,
that sign MUST be U+2212, written by `formatPqpCell` and the flight list's `formatCount` through
`withMinusSign` in `src/lib/components/list-table.ts` (card #130), because tabular figures widen a
hyphen until it reads as a dash and a gap. A form field, the API and an export MUST keep the hyphen.

The list's table is drawn as the flight list's is (card #129), by the shared component
`src/lib/components/ListTable.svelte`, which both lists and the import preview use. RFC 2119
keywords; the capitals are load-bearing. Its first column, Year, shows each calendar year once, in a
cell that spans that year's rows, centred, on the page colour and off the stripes, with a heavier
rule between one year's rows and the next, and the Date column keeps the full date. Year, Date,
PQF and Annual are centred, PQP is right-aligned in tabular figures, and Description and Actions are
left-aligned, each header as its cells. Each column's alignment MUST be set by a class on its header
and its cells, never by position, because the Year cell spans its rows. Every cell MUST have the
same padding at each side, `--mdt-space-2`, except the flight list's Ticket column, its header and its
cells, which MUST have `--mdt-ticket-cell-padding`, 3px less (Terry, 2026-12-18: "Narrow its padding",
card #188), so that the gaps beside it are 3px narrower. Every column MUST be as wide as its content except
one, which takes the rest of the table's width: Description on `/activity` and Actions on
`/flights`. So the gaps between columns are equal on both lists, but for the two beside the Ticket column, and the flight list, with a price
in another currency, fits a 1,280-pixel window. `e2e/list-tables.e2e.ts` measures this in WebKit.
ListTable's rules reach the page's cells through `:global` under its own table only, so it is not a
global stylesheet. Both lists group their rows by year with `groupByYear` in
`src/lib/components/list-table.ts`. The first Edit icon of each row starts where the Actions
header's text starts, so the gap before Actions matches the others. Each icon keeps its 32-pixel
target, and the last one ends at the cell's content edge, so that its focus ring is not clipped by
the scrolling box.

The flight list and a flight's own page show the flight costs of v1.07 (card #185, Terry, 2026-12-18,
on card #86). RFC 2119 keywords; the capitals are load-bearing. Everything here is for a computer's
width, 64rem and up, and a phone's list keeps the columns it had. The list gains `PQP per $`,
`$ per mile` and `Ticket` after Miles Flown. Its ratios come from `flightRatios` in
`src/lib/flight-costs.ts`, called by `ratiosOfFlight` in `src/lib/flight-display.ts` with the flight's
real price, a typed one or its ticket's share, or else its estimate, so an estimated price shows with
`est.` after its figures, in the box that the currency's code uses, and has no PQP per $. A ratio with
nothing behind it is an empty cell, with no dash or zero. Miles Flown is the miles the API works
out. The Ticket cell is a link to `/tickets/<id>` that reads the ticket's number of flights, such as
`2 flights` or `1 flight`, with no airfare, to keep the column narrow (Terry, 2026-12-18: "Shorten it";
card #188). The list works each ticket out from its own flights, counting them, because it holds every
flight, so the Ticket column costs no request. A New ticket
button, beside Add a flight, links to `/tickets/new`. Because the table is then about 1,240 pixels wide,
more than the 1,080 that the layout's main column leaves, from 64rem up its scrolling box is as wide
as the window less the column's side padding, up to 90rem, so that the table still fits a 1,280-pixel
window with Actions visible, a price in another currency included, and a flight on a ticket too. That
needs the Ticket column's padding to be narrower, 5px at each side, from the variable
`--mdt-ticket-cell-padding`, against the 8px of every other cell (Terry, 2026-12-18: "Narrow its
padding", on card #188). The Ticket column is the one exception to the rule that every cell of a list has
the same padding, and `e2e/list-tables.e2e.ts` allows it and no other. A flight's page loads its ticket, when it has one, with one
more read, `GET` of the ticket. Its price field is then disabled with the flight's share and the note
`Set by its ticket: $1,284.50, 2 flights`, a link to the ticket. The form MUST NOT send `priceCents` for
such a flight (`updateFlight` leaves the key out), and the estimate of a flight with none is never the
form's price. The flown miles field is gone, because the server works them out; a `Ratios` block,
Miles flown, PQP per $ and $ per mile, takes its place, each figure left out where nothing is behind it.

The pages do not load the airport table, which `src/lib/airport-table-loading.spec.ts`
checks. Each page's `load` is universal, a `+page.ts` that runs in the browser (E1.1-T02-S06, card
#101): `/activity` reads `GET /api/2026-12-21/pqp-activity` and `/activity/<uuid>` reads
`GET /api/2026-12-21/pqp-activity/<uuid>` through `readJson` in `src/lib/api-client.ts`, and
`/activity/new` reads nothing. The reads are in `src/lib/activity-reads.ts`, which turns the API's
PQP, a JSON number, into tenths with `pqpToTenths` and refuses a body whose PQP is not a
whole number of tenths, so the list and the form show what they showed when the pages read the
database. The list keeps the API's order, newest activity date first and then the most recently
saved first, and a row that is not there shows `PQP activity not found.` with a 404 on the page. A
save goes on to `/activity` with `goto(..., { invalidateAll: true })` and a delete calls
`invalidateAll()`, and both rerun the list's load. The logic is in `src/lib/activity-client.ts`,
which sends its writes through the shared `src/lib/api-client.ts`, `src/lib/activity-form.ts` and
`src/lib/activity-display.ts`, and the form and the dialog are in `src/lib/components/`.
The activity form has the same Cancel link, to `/activity`, on its add and edit pages, and treats a
save that lands after it was left the same way, reading the activity API path again.

The JSON API of version `2026-12-21` serves the flights at `/api/2026-12-21/flights` (`GET` and
`POST`) and `/api/2026-12-21/flights/<id>` (`GET`, `PUT` and `DELETE`), a bulk import at
`/api/2026-12-21/flights/imports` (`POST`) for flights and PQP activity together, PQP activity rows
at `/api/2026-12-21/pqp-activity` (`GET` and `POST`) and `/api/2026-12-21/pqp-activity/<id>`
(`GET`, `PUT` and `DELETE`), tickets at `/api/2026-12-21/tickets` (`GET` and `POST`) and
`/api/2026-12-21/tickets/<id>` (`GET`, `PUT` and `DELETE`), the years, the export and the status read
below. Version `2026-12-11`
was set on 2026-12-10 for the PQP activity resources (card #52), and every flight resource kept the
contract it had under `2026-12-10`. Version `2026-12-12` was set on 2026-12-11 for the export (card
#77), and every other resource kept the contract it had under `2026-12-11`. Version `2026-12-14` was
set on 2026-12-13 for the status read (card #96; Terry, 2026-12-13, because the footer's read is a
new resource), and every other resource kept the contract it had under `2026-12-12`. Version
`2026-12-16` was set on 2026-12-16 for the pace's estimate (card #152), which took the place of the
straight line's fields in `GET .../years` and `GET .../years/<yyyy>`, and every other resource kept the
contract it had under `2026-12-14`. Version `2026-12-17` was set on 2026-12-17 for the margin of a tier
with its PQP reached and too few United-operated flights (card #161), which the years' reader checks. The
JSON kept its shape, and every other resource kept the contract it had under `2026-12-16`. Each tier of
the pace gained the field `toBook` later that day (card #163), which kept the date, because a tab that
does not know the field ignores it. Version `2026-12-18` was set on 2026-12-17, a day ahead because that
day's date was taken, for the `toBook` of a tier on pace (card #166). The reader of a tab on `2026-12-17`
checks that such a tier has none, and would refuse the years with the message for an unexpected answer, and
not the one that the app was updated. The JSON kept its shape, and every other resource kept the contract
it had under `2026-12-17`. Version `2026-12-19` was set on 2026-12-17, ahead for the same reason, for the
cabin `premium_plus` (card #168), which a flight, the import, the export and a year's `toBook` can carry.
The reader of a tab on `2026-12-18` refuses a cabin that it does not know, so one Premium Plus flight would
turn its flight list, and its years once the cabin had a past trip, into the page for an unexpected answer.
The JSON kept its shape, and every resource kept the contract it had under `2026-12-18`, apart from that
one new value. Version `2026-12-20` was set on 2026-12-17, ahead for the same reason, for each tier's
`chancePercent` and the pace's `range` and `whatIfs` in the years (card #172). The reader of a tab on
`2026-12-19` ignores them, but the reader of `2026-12-20` requires them and checks them against the rest of
the pace. Every resource keeps the contract it had under `2026-12-19`, apart from those three fields.
Version `2026-12-21` was set on 2026-12-18, ahead of its date in UTC, first for v1.07 (card #180), which adds the
tickets resource, the flight fields and the years API's cost fields; every resource keeps the contract it had
under `2026-12-20`, the order of each list included, so that the stories of v1.07 add their fields to one date.
Versions `2026-12-09`, `2026-12-10`, `2026-12-11`, `2026-12-12`, `2026-12-14`, `2026-12-16`, `2026-12-17`,
`2026-12-18`, `2026-12-19` and `2026-12-20` are retired, and answer 404 like any other version the app does not serve,
with the problem `type` that tells an old tab the app was updated. All ten were retired because the
app's pages were their only caller. Terry has no unattended export script (cards #93 and #104), so
retiring `2026-12-12`, `2026-12-14`, `2026-12-16`, `2026-12-17`, `2026-12-18` and `2026-12-19`, which
served the export, broke nothing outside the app. A script
he writes later MUST call the date the app serves, and MUST change with it.

The order of each list is part of the contract from version `2026-12-14`. `GET .../flights` lists
the newest departure date first, then, within a date, the most recently saved first. `GET
.../pqp-activity` lists the newest activity date first, then, within a date, the most recently saved
first, which is exactly the reverse of the oldest-first order that the import page reads. `GET
.../years` lists the newest year first. The most recently saved is the later `created_at`, which
has a resolution of one second, and, within a second, the higher rowid of the table, so that a
flight or a row later in an import comes first. The rowid follows the order the rows were written
only until the table's rows are written again. A restore from a backup writes them in the order of
their ids, so after one, rows saved in the same second are listed in the reverse order of their
ids, and a migration that rebuilds the table sets the rowids in the order it copies the rows. The
order is the same on every call either way. Before `2026-12-14`, flights saved in the same second were
listed by id. Tests in `src/lib/server/flights.spec.ts`, `src/lib/server/pqp-activity.spec.ts` and
the endpoints' specs pin each order.

The status read (card #96) is `GET /api/2026-12-21/status`, and `HEAD`; any other method is a 405
with `Allow`. It answers `{ "schemaVersion", "asOf", "latestBackup" }` with `Cache-Control:
no-store`. `schemaVersion` is the newest row of `schema_version`, or null when it cannot be read,
which leaves `latestBackup` as it is. `asOf` is the Worker's time in UTC, ISO 8601 with
milliseconds. `latestBackup` is `{ "state", "takenAt" }`: `state` is `none` when the bucket holds
no backup, `unknown` when its list or the newest backup's name cannot be read, `future` when the
time in the newest name is more than 5 minutes after `asOf`, `stale` when it is more than 2 days
before `asOf`, and `current` otherwise. `state` is one of these five values under this date, and a
new one MUST get a new date, because a caller that handles every state cannot handle another.
`takenAt` is the time in the newest name in ISO 8601 UTC to the second, such as
`2099-01-01T09:17:00Z`, or null for `none` and `unknown`. The 2 days
and the 5 minutes are `MAX_AGE_MS` and `MAX_FUTURE_MS` in `src/lib/server/backup-format.ts`, which
the restore drill uses too. It reads only the backup bucket's list of names, never a backup. The
export's service token is refused on it, because it is not one of `EXPORT_PATHS`. The logic is in
`src/lib/server/status.ts` and `readBackupStatus` in `src/lib/server/backup.ts`.

The export (card #77) is three read-only files, each `GET` and `HEAD` only, so any other method is a
405 with `Allow`. `GET /api/2026-12-21/export` is JSON,
`{ "apiVersion", "schemaVersion", "exportedAt", "flights", "activity", "tickets" }`: `flights` is every
flight as `GET .../flights` gives it and `activity` every row as `GET .../pqp-activity` gives it, in the
same order, and `tickets` is every saved ticket, read with the schema version in one D1 batch, so that a
write cannot land between them, and `exportedAt` is the time in UTC. So each flight has the fields of
card #181: its real price, its `estimatedPriceCents`, its `ticketId`, the id of its ticket or null, as
its last key, and its `flownMiles`, the distance worked out from its two airports, never the typed
value that is stored, and null only when an airport has no coordinates. A ticket is `{ "id", "airfareCents" }`, oldest first: `airfareCents` is the airfare of the
whole ticket in US cents, and it is not split across the ticket's flights, because a flight's share is
worked out on every read. A ticket with no flight is listed, and a `ticketId` that names no saved ticket is
null, as it is on every read of a flight. No export resource was added, so Access's rule and the Worker's
three export resources stay as they were; a reader that takes the JSON's keys by name keeps working, and
a new key is only added. `flights` and `activity` are accepted as they are by the bulk
import, which ignores their ids, airline, currency, `flownMiles`, `estimatedPriceCents` and `ticketId`,
and a test checks that; the whole
file is not an import body, because the import refuses other top-level keys, and the import does not
read `tickets`, so an import never puts a flight on a ticket. Three limits of the import stop
some exports from going back in as they are. A flight saved before migration 0003 has no flight
number, and the import refuses it, as a `POST` does. Two flights with the same departure date,
flight number, origin and destination, which a `POST` saves, are repeats of each other to the
import, so it answers 409 and saves nothing; repeated activity rows are each saved. And an import
holds at most 1,000 flights, activity rows and updates in all, and 1 MiB of body, so a larger
export has to be split to go back in. `GET
/api/2026-12-21/export/flights.csv` and `GET /api/2026-12-21/export/pqp-activity.csv` are
`text/csv; charset=utf-8`: a header row of the JSON's field names, then one row per item in the
JSON's order. The flights' file ends with two columns that the JSON's flight does not have as such,
`ticket_id` and `ticket_airfare_cents` (card #182), after every column it had and after
`estimatedPriceCents` (card #181), so that a reader that takes columns by position, or by name, keeps
working. `ticket_id` is the flight's `ticketId`, and
`ticket_airfare_cents` is the airfare of the whole ticket, repeated on the row of each of its flights,
so a sum of the column over a ticket's rows counts the airfare once for each flight; both are empty
for a flight on no ticket. The rows have RFC 4180 quoting and CRLF line ends, a null as an empty field, booleans as `true`
and `false`, and numbers as the JSON gives them. A field is not changed to guard a spreadsheet
against a formula, because that would change the data on a round trip. Each answers
`Content-Disposition: attachment` with a file name dated in UTC, such as
`mileage-dollar-tracker-flights-2099-01-01.csv`, and `Cache-Control: no-store`. The three paths are
`EXPORT_PATHS` in `src/lib/api.ts`. The page `/export`, last in the main navigation, offers the
three in a select labelled `Export type`, whose first option is blank, beside a `Create Export`
button that is disabled while the blank option is chosen (card #131, from Terry's demo). The button
clicks a temporary link to the chosen path that carries `download`, so the browser fetches the file
itself, the page never reads it and never leaves, and the choice then goes back to blank. A link's
download cannot be watched from the page, so before the click the page makes the footer's status
read, with `redirect: 'manual'` and `cache: 'no-store'`, reads only its status and type, and goes on
only on a 200 (architect's ruling on #131). The page detects four failures, and for each it says so
in an alert and keeps the choice: the status read's redirect, which is an expired Access session;
any other status of the status read; a network failure, offline included; and a click on the link
that throws. A repeated failure puts a new alert in place of the old one, so that it is said again.
The page does not detect an export that fails after the status read passed: the browser saves that
answer as the file. While the status read runs the select is disabled, so that the choice shown is
the one that downloads, and a click on the button is ignored, so that a double click gives one
download; and after a download the focus goes to the select. `e2e/export.e2e.ts` checks this in
WebKit on the seed, reading only each download's path and file name and deleting the file. The page
is not prerendered, has no form action, so a `POST` to it is a 405, and does not load the airport
table. An export holds personal data, so it MUST NOT be committed, as the Privacy section says.

An unattended script fetches the export with the export's Access service token (card #79), which
Terry creates and keeps: it sends the token's Client ID and Client Secret in the
`CF-Access-Client-Id` and `CF-Access-Client-Secret` headers, and Access then adds a token for the
export's Access application. The script SHOULD read the two headers from a file only its user can
read, such as `curl -H @export-headers.txt https://<host>/api/2026-12-21/export`, where the file
holds the line `CF-Access-Client-Id: <Client ID>` and the line `CF-Access-Client-Secret: <Client
Secret>`, so that the Client Secret is never on a command line, where other processes can see it.
The token reaches nothing else. Access lets it through only on paths under `/api/` that end in
`/export` and on anything under them, and refuses it everywhere else before the Worker runs. On the
paths Access lets it through, the Worker admits it only on a `GET` or `HEAD` of exactly one of the
three export paths of the served date, with no `?` in the URL, matched on the parsed path and
SvelteKit's route, and refuses it with a 403 on any other path, method or query string, and with
any other Client ID. The Worker knows the Client ID from its secret `ACCESS_EXPORT_CLIENT_ID`, and
admits no service token without it. When the API date changes, the script's path MUST change with
it, because a retired date's export is refused like any other path. On the export's paths, Access
gives Terry's browser a token for the export's application, which the Worker accepts on the export
only; that his sign-in keeps working on the export's paths and everywhere else is checked by his
signed-in step in card #79's Done when.

A PQP activity row is `{ "id", "activityDate", "description", "pqp", "pqf", "annualRecurring" }`: `pqp`
is a JSON number of PQP whose value has at most one decimal place, converted from the stored tenths,
`pqf` is the JSON number 0 or 1, and `annualRecurring` is a JSON boolean. A `POST` or `PUT` takes the
same fields, and ignores an `id`. Its `pqp` is a JSON number other than 0, whose value has at most one decimal place (`12.50` is read as 12.5), and
at most 1,000,000 either way. Its `pqf`
is 0 or 1, and a missing or `null` one is 0; a boolean is refused. Its `annualRecurring` (card #149)
is `true` or `false`, and a missing or `null` one is `false`, so a `PUT` without it clears the mark;
0, 1 and text are refused. The field is new and optional, so the API keeps its date. Any other key is
refused. The rules are those of `src/lib/pqp-activity-rules.ts`, a body is read by `src/lib/pqp-activity-json.ts`,
a `GET` of the collection lists the newest activity date first, a `POST` answers 201 with a
`Location`, and an id that is not a lower-case UUIDv4 is a 404. Every other answer below holds for
these resources as for a flight's.

An optional `Idempotency-Key` request header (card #103; Terry, 2026-12-13, question 3 on #83)
makes `POST .../flights` and `POST .../pqp-activity` safe to retry, and `POST .../tickets` too from
card #181, following the IETF draft
`draft-ietf-httpapi-idempotency-key-header`. It is optional, so the API keeps its date, and a
`POST` without it is answered as before. Its value MUST be a lower-case UUIDv4, either as the
draft's Structured Field String, such as `Idempotency-Key: "00000000-0000-4000-8000-000000000000"`,
or bare; any other value, an empty one included, is a 400 that names the header in its `detail`,
checked after the media type and before the body. Every other route ignores the header. Migration
`0007`, at schema version 7, adds the `idempotency_keys` table, for both adds: the key as its
primary key, the resource (`flights`, `pqp-activity` or, from migration `0011`, `tickets`), the id of the row the add saved, the
SHA-256 of the body and `created_at`. The hash covers the body's fields after the API has read and
checked them, as the row is saved, by name, in canonical JSON with sorted keys and no whitespace.
So the order of the keys, the spacing, an ignored `id`, a lower-case airport code that is saved in
capitals, a missing optional field that is saved as null, a PQP of `12.50` that is saved as 12.5 and
a description that is saved trimmed all count as the same body. An activity row's `annualRecurring`
is in the hash only when it is true, so that a marked row is another body, a missing mark and `false`
are the same one, and a key saved before the field existed still matches a retry of its add. A new
key is saved in the same D1 batch as the row, so both are saved or neither, and an add refused before its write, such as a
400, saves no key. A repeat, with the same key, collection and body while the row is still saved,
answers 201 with the same id, `Location` and the row as it is now, and saves nothing. The same key
with another body or collection is a 422 problem, and the same key whose row has since been deleted
is a 409 problem that says the add was saved and the row later deleted; neither saves anything. Two
requests with one key racing save one row: the loser's batch fails on the key's primary key, saves
nothing, and is answered from the winner's key. A key lasts 24 hours, `IDEMPOTENCY_KEY_TTL_MS`,
and its age is counted in whole seconds of `created_at`, which keeps no fraction of a second. A key
24 hours old or older counts as unknown, whether or not it has been deleted, and the batch of each
keyed `POST` that saves a row deletes every such key, so the backup cron does not. The add
pages each make one key with `crypto.randomUUID()` when the form opens and send it on every attempt
from that form, so the message for a network failure says that adding again from the same form is
safe, and a 422 or a 409 shows a message of its own. A reload makes a new key. Edits, deletes and
the import send none. The logic is in `src/lib/server/idempotency.ts` and
`src/lib/idempotency-key.ts`, and `src/lib/server/idempotency.spec.ts` and
`src/routes/api/2026-12-21/idempotency-key.spec.ts` test each case, the race and the 24 hours with a
fixed clock.

A ticket (card #181; Terry, 2026-12-18, Q1 to Q3 and Q6 on #86) is one base airfare with its flights
linked to it, and its JSON is `{ "id", "airfareCents", "flights" }`: the airfare in whole US cents, and
each flight as `{ "id", "shareCents" }`, its share of the airfare split by PQP as "Data per flight" says,
in the order of the split, by date, then flight number, then id. The shares add up to the airfare. `GET
.../tickets` lists every ticket, the most recently saved first, then, within a second, the higher rowid
first, as the flights are listed. `POST .../tickets` takes `{ "airfareCents", "flightIds" }`, an
airfare in whole cents above zero and a list of 1 to 100 flight ids with none twice, and answers 201 with
a `Location` and the ticket; `PUT .../tickets/<id>` takes the same body and replaces the airfare and the
flights; and `DELETE .../tickets/<id>` answers 204. A body's `id` and `flights` are ignored, and any other
key is refused. The rules are those of `src/lib/ticket-json.ts`, and the writes are in
`src/lib/server/tickets.ts`. Each flight of a ticket MUST exist and MUST be on no other ticket, and any
flight MAY be picked, past or booked. A flight that is not saved or is on another ticket is a 409 that
lists each one under `flightConflicts` as `{ "id", "reason" }`, `reason` being `not-found` or
`on-another-ticket`, and saves nothing. The check runs inside the D1 batch that writes, so two tickets
racing for one flight save one. A ticket MUST have at least one flight, so a `PUT` with an empty list is
a 400 like any bad body; to take every flight off, the ticket is deleted. No other route can empty a
ticket either, because a flight on a ticket cannot be deleted, and the API reads a ticket left with no
flight, which only a restore part way through can leave, with an empty `flights`. Linking a flight to a
ticket clears its typed price in the same batch. A flight taken off its ticket by a `PUT`, or left by a
`DELETE` of its ticket, has no price, so it is estimated, and its `ticket_id` is cleared in the same
batch as the write, because the column has no foreign key. A `POST` takes the optional
`Idempotency-Key` described above, with the resource `tickets`; its hash covers `airfareCents` and the
flight ids sorted and joined by commas, so the order of the ids does not make another body. An id that
is not a lower-case UUIDv4 is a 404, and every other answer below holds for these resources as for a
flight's.

A flight's JSON has four fields from v1.07 (card #181), each read-only, so a body's value for one is
ignored, whatever it is, as `currency` is, and a flight from `GET` is still a body that `POST` takes.
`priceCents` is the flight's real price: its share of its ticket, or else its typed price above zero, or
else null. A typed price of zero is null here, and a typed price in a currency other than US dollars,
which only a row saved before the currency became a constant can have, is still shown in its
`currency`. `currency` is `USD` for a share. `estimatedPriceCents` is the estimate, the flight's PQP in
dollars, for a flight with no real price and PQP above zero, and otherwise null, so at most one of the
two is a number. `ticketId` is the id of the saved ticket the flight is on, or null. `flownMiles` is the
great-circle miles between the two airports, worked out by `src/lib/flown-miles.ts` for every flight in
place of the miles typed before v1.07, or null when an airport has no coordinates. The server no longer
writes the `flown_miles` column, so an edit keeps what was saved there before v1.07, and the form's miles
are not sent. A flight on a ticket takes its price from the ticket, so a `PUT` that gives one a price
above zero is a 400 keyed `priceCents` that saves nothing, and a `PUT` of a ticketed flight's own `GET`
body, which carries its share, is refused for that reason; a `PUT` with no price, or a price of zero,
is taken, and the flight keeps no typed price. A `POST` makes a flight on no ticket, so its price is
always its own. A flight on a ticket cannot be deleted until it is taken off its ticket: a `DELETE` of
one is a 409 that says so, and deletes nothing. The import never sets a price on a flight on a ticket,
because its new flights are on no ticket and its updates change only the PQP and the PQF, and a PQP it
corrects re-splits the ticket on the next read. The pages' reader, `src/lib/flight-reads.ts`, checks
each of the four fields and their rules, and the export's flights are exactly as the API gives them.

For the flights, `cabin`, `fareClass` and `priceCents` are optional: a missing or `null` one is saved and returned as `null`,
and any other value is checked by the same rule as before. A `cabin` is a stored value, such as `premium_economy`, and a
name that a page shows, such as `Economy Plus`, is refused. An origin or destination that is not a
code in the airport table is refused, and a known code in lower case is saved in capitals. The
import takes `{ "flights": [ ... ] }`, each flight as a `POST` takes it, and saves every flight in
one D1 batch or none: a 400 lists each invalid flight's index and field errors under `invalid`, and
a 409 lists under `duplicates` each flight with the same departure date, flight number, origin and
destination as a saved flight (`savedId`) or an earlier flight of the body (`duplicateOf`). A 201
answers `{ "flights": [ ... ] }`, with their ids, in the order sent. The import also takes an
optional `"activity"` array of PQP activity rows, each as a `POST` to `.../pqp-activity` takes it,
and saves them in the same D1 batch as the flights (card #55). A body without it is read as before,
so the API keeps its date. `flights` can then be empty, and a body with no item at all is a 400.
A row is saved as annual recurring only when it carries `"annualRecurring": true`, which the import
page never sends (card #149). The mark, like the PQF, is not compared, so a row that differs from a
saved one only in its mark is a duplicate, and an import changes no saved row's mark.
An activity row of an import MAY also carry `savedCopies`, the number of saved rows with its date,
description and PQP that the caller counted, a whole number from 0 to 1,000,000, and a missing or
`null` one is 0 (card #64). Copies of one row in a body are each saved, and every copy MUST carry
the same `savedCopies`. The k copies of a row stand for its copies `savedCopies` + 1 to
`savedCopies` + k, and copy j is a duplicate when `savedCopies` + j is at most the number saved.
So a body that repeats no row and sends no `savedCopies` is answered as before, and the API keeps
its date. A body that repeats an activity row, which was a 409 naming the repeat under `duplicateOf`,
is now a 201 that saves every copy. That change keeps the date `2026-12-11`, because the app's pages
are its only caller and the page before card #64 never sent a repeated row. A 400 lists each invalid row's index and field errors under `invalidActivity`, and a 409
lists under `activityDuplicates` each row that is a duplicate by that rule, with the id of the
saved row it is a copy of (`savedId`), beside the flights' `invalid` and `duplicates`. A 201
answers `"activity"` beside `"flights"`, each in the order sent. The import also takes an optional
`"updates"` array (card #66), each `{ "id", "pqp", "pqf", "previousPqp", "previousPqf" }`: a saved
flight's id, the PQP and PQF to save, and the saved PQP and PQF that the caller read. `pqp` and
`previousPqp` follow a flight's PQP rule, `pqf` and `previousPqf` are booleans, the id is a
lower-case UUIDv4, every key is required, any other key is refused, and so is a second update of
one id. The field is new and optional, so the API keeps its date. `flights` can be empty when
`updates` is not, and a body with no item at all is still a 400. A 400 lists each invalid update's
index and field errors under `invalidUpdates`. The server MUST refuse the whole import with its 409
when any update's flight is gone or no longer has its `previousPqp` and `previousPqf`, listing each
such update under `updateConflicts` with its index and id, and MUST make that check inside the D1
batch that saves the import, as the guard of `savedCopies` does, so that a flight edited or
corrected between the caller's read and the write is never overwritten and nothing is saved. An
update changes only the PQP, the PQF and `updated_at`. A 201 answers `"updates"`, each corrected
flight in full in the order sent, beside `"flights"` and `"activity"`. An import holds at most 1,000
flights, activity rows and updates in all, and more is a 413. A single `POST` does not check for
duplicates. Errors are `application/problem+json`, a `POST` or `PUT` whose body is not
`application/json` is answered with 415, a body of more than 64 KiB, or 1 MiB for an import, with
413, any other method with 405 and an `Allow` header, and any other path under `/api/`, an unserved
version included, with 404. It sends no CORS headers. `flightNumber` is null for a flight saved
before migration 0003, and the API requires one on a `POST` or `PUT`, so a `PUT` of such a flight's
own body is a 400 until a number is supplied. SvelteKit answers two cases before the Access hook
runs, and neither is problem JSON: a 308 redirect for a trailing slash, and a 403 for a `POST`,
`PUT`, `PATCH` or `DELETE` that has a form content type or none and no matching `Origin` header,
such as a bare `curl -X DELETE`. The version is `API_VERSION` in `src/lib/api.ts`, and the form and
the API check a flight with the same rules, in `src/lib/flight-rules.ts`. The pages write through
it, with `fetch` at that version: adding sends a `POST`, saving an edit a `PUT` and the list
dialog's Delete a `DELETE`, and no write reloads the whole page. An add or a save goes on to
`/flights` with fresh data, and a delete stays on `/flights` and refreshes the list. A 400 shows
each field's message beside the field and keeps what was typed. A network failure, a 404, a 413, a
415, a 5xx, a redirect to a login or any other unexpected answer shows a message on the page. The
submit button, and the dialog's Delete and Cancel, are disabled while a request is in flight. The
flight form, on both the add and the edit page, also has a Cancel link after its submit button,
drawn as the secondary button, to `/flights`. It saves nothing and stays usable while a save is in
flight. Leaving does not cancel a request already sent, so that save can still be written, but the
form, once left, shows no error from it and does not take the person on to the list. It only reads
the list's API path again, with `invalidate`, so that a page the person has gone on to keeps what
they typed. The
pages' form actions are gone, so a `POST` to `/flights`, `/flights/new`, `/flights/import` or
`/flights/<id>` is answered with 405, which CI checks on a running server with
`scripts/check-pages-405.js`. The flight pages' `load` functions are universal and read the API through
`readJson`: `/flights` reads the flight list, `/flights/<id>` reads that flight, with "Flight not found."
for a 404 and for an id that is not a lower-case UUIDv4, and `/flights/new` reads nothing. No page has a
server load: every page's data comes through the API, which a spec checks (see Development).

The ticket pages (card #184; Terry, 2026-12-18, Q1 on #86) are desktop pages, like the lists and forms:
`/tickets/new` makes a ticket and `/tickets/<id>` changes or deletes one. Terry types the base airfare in
US dollars and cents, once, and ticks flights from the table, which lists the flights that have no
ticket, newest departure first, and on `/tickets/<id>` the ticket's own flights as well. The table shows
each ticked flight's share of the airfare before it is saved, worked out by `splitAirfare` as the server
will work it out, and ends in a total row whose share is the airfare exactly, with the flights and PQP it
adds up. A blank, zero or negative airfare and a ticket with no flight are refused in the browser, and a
ticket loses all its flights only by a delete. The new page sends one `Idempotency-Key`, made when it
opens, on every attempt, so that saving again after a lost answer cannot make the ticket twice. A 409 that
names flights, because one is missing or has gone onto another ticket, shows them under the table and
keeps what was typed and ticked. The Delete ticket button asks first, in a dialog built as the flight
list's is, and a delete or a save goes on to `/flights` with fresh data. Both pages read through
`readJson`, `/tickets/<id>` answering "Ticket not found." for a 404 and for an id that is not a
lower-case UUIDv4, and a `POST` to either is answered with 405. The code is `src/lib/ticket-form.ts`
(the airfare and the preview), `src/lib/ticket-reads.ts`, `src/lib/ticket-client.ts` and the components
`TicketForm.svelte` and `DeleteTicketDialog.svelte`. `e2e/seed.sql` seeds one ticket of two flights in a
year with no thresholds, so that the flight list, the ticket pages and the shell and contrast checks have a
ticket to show, and so that the list tests of its width at 1,280 pixels, with a price in another currency
too, see a flight on a ticket (card #188). `e2e/ticket-page.e2e.ts` answers its reads with made-up rows
instead, and the contrast check opens the ticket's delete dialog as well as the flight's.

## Development

RFC 2119 keywords; the capitals are load-bearing.

Development MUST use the Node version in [.nvmrc](.nvmrc); `engine-strict` refuses any other major
version. Run `npm ci` once, then `npm run db:migrate:local` once, then:

| Command | Does |
|---|---|
| `npm run db:migrate:local` | Applies the migrations in `migrations/` to the local D1 database |
| `npm run db:migrate:remote` | Applies them to the remote D1 database; only the deploy workflow runs it, because only GitHub Actions holds the Cloudflare token |
| `npm run dev` | Starts the dev server |
| `npm run check` | Generates the Worker types and runs `svelte-check` |
| `npm run lint` | Runs Prettier, Oxlint with type information (`.oxlintrc.json`) and ESLint's Svelte rules (`eslint.config.js`), and fails on any error |
| `npm test` | Runs the Vitest tests once |
| `npm run build` | Generates the Worker types and builds the app |
| `npm run airports:build` | Rebuilds the airport table from a downloaded `airports.csv`; see "The airport table" below |
| `npm run preview` | Serves the built Worker in workerd, as Cloudflare runs it |
| `npm run e2e:seed` | Adds the fictional rows of `e2e/seed.sql` to the local database, for the phone guard below |
| `npm run e2e` | Runs the phone guard below in WebKit against `npm run dev` |
| `node scripts/check-shell.js` | Runs the shell check below against `npm run dev`'s pages, with the local database migrated and seeded |
| `npm run contrast` | Runs the contrast check below in WebKit against `npm run dev`'s pages, with the local database migrated and seeded |
| `node scripts/check-built-shell-preload.js` | Checks every page's shell from the built Worker preloads the root error page's module and stylesheet once each; see "Page-load speed" below |
| `node scripts/measure-page-load.js` | Times `/pace` and `/flights` in WebKit on a phone's connection against the built Worker; see "Page-load speed" below |

CI runs `npm ci`, check, lint, test, the 405 check, the phone guard, the seed of the ticket, the shell
check, the contrast check, build and the built shell's preload check on every pull request and every push to `main`, then
starts `npm run preview` and requires the built Worker to answer 403 to a request without an Access
token, which proves the token check is live in the build. It then fires the built Worker's
`scheduled` handler under `npm run preview` and requires a valid backup in local R2
(`scripts/check-preview-backup.js`). It also checks that the dev bypass below
is in neither that build nor one made with `NODE_ENV=development`.

**The shell check and the server-load spec** (card #105) guard the rule that the app shell carries
no data and that no page reads D1 except through the API.

- **`scripts/check-shell.js`** starts Vite's dev server, which needs no Access token, and fetches the
  raw HTML of every page with no JavaScript: `/pace`, `/years`, `/flights`, `/flights/new`, the
  seeded flight's edit page, the edit page of a flight on the seeded ticket, `/flights/import`,
  `/activity`, `/activity/new`, the seeded activity row's edit page, `/tickets/new`, the seeded
  ticket's page and `/export`. The edit pages' ids are the seed's own fixed `uuid`s. With
  server-side rendering off, that HTML is the shell alone. Each page MUST answer 200, MUST carry
  both `PAGE_MARKS` of `scripts/deploy-access-verdict.js`, which the deploy's checks use to
  recognise the app's page, and MUST carry none of the values only `e2e/seed.sql` produces, listed
  in `SEED_ONLY` in `scripts/shell-verdict.js`, such as `10,700.6`, its flight numbers and its long
  activity description. It also fails when the API does not find the seeded flight and activity
  row, so that an unseeded database cannot pass it. CI runs it after `npm run e2e:seed`.
  `scripts/shell-verdict.spec.js` proves that it fails on a page that carries each value, and that
  every value is in the seed.
- **`src/routes/no-server-load.spec.ts`** fails if any `+page.server.ts`, `+page.server.js`,
  `+layout.server.ts` or `+layout.server.js` exists under `src/routes`, so no page reads D1 except
  through the API. The export page has none, so it is still not prerendered (the root layout's
  `prerender = false`, which `src/routes/layout.spec.ts` checks), still answers a `POST` with 405
  (`scripts/check-pages-405.js`) and still does not load the airport table
  (`src/lib/airport-table-loading.spec.ts`).

**The phone guard** (card #74) fails when `/pace` or `/years` scrolls sideways on Terry's phone, the
only pages that need to work there (Terry, 2026-12-11). `e2e/phone.e2e.ts` opens each in WebKit
at the iPhone 16 Pro's 402 by 874 CSS pixels at 3 device pixels per CSS pixel (`playwright.config.ts`),
waits for the footer's `Latest backup:` line, which arrives by its own read of the status, and
fails when `document.documentElement.scrollWidth` is greater than the viewport's width, naming the
page and the widest element. It checks each page in both schemes, dark and light, set by the stored
choice `mdt-theme` before the page loads, and requires the html element's `data-theme` to match. On
both pages it also requires that each tier has exactly one badge, which does not wrap, is at the
body's size or larger, and is in its place: beside the tier's name, in one heading with it on
`/years`, with a date beside it and a line under it (cards #117, #141 and #143).
That line does not wrap either (card #142).
It then serves fictional years that show all four badges and every kind of line, and checks on both
pages, at 402 and at 1280 pixels, what each tier says, to the eye and to a screen reader, and that
neither page scrolls sideways. It checks that `/years` shows what is for planning, such as the
United-operated flights and each tier's PQP needed and earned, at 1024 and 1280 pixels, and at 402 and
1023 hides it with no rule, gap or words left behind. With text enlarged to 150% at 402 pixels and to
125% at 320, neither page scrolls sideways, nor does `/years` at 175% at 402, and a date too wide for
its place drops under its badge. Before the tests, a
warm-up visits each page once and waits up to a minute for its footer, because `npm run dev` builds
a page's modules on its first visit, and on a slow runner that build outlasted the 5-second wait of
a test's first check (card #117). It runs against `npm run dev`, which needs no Access token, and
reads no secret. To run it, install WebKit once with `npx playwright install --with-deps webkit`,
then run `npm run db:migrate:local`, `npm run e2e:seed` and `npm run e2e`. `e2e/seed.sql` is
fictional, with flight numbers 9990 to 9999 and only the airports `NRT`, `CDG`, `SYD`, `GRU` and
`JNB`, and a PQP activity row with a long description and PQP over 10,000. It MUST NOT be built from
real data. Neither page shows a flight's number, airport or carrier, or an activity's description,
so the rows exercise a paced year with a PQP total over 10,000. **The seed's year is not fixed:**
`scripts/seed-year.js` takes the activity year that contains the time a day from now in UTC if
`src/lib/qualification-years.json` has thresholds for it, and otherwise the earliest later year that
has them, or today's year when there is none, which is December 31 of the last year in the file.
The seed script and the checks all use it. The seeded flights' PQP rises through the year to the last,
on December 31, so on every day the flights still to come earn more than the flights flown by then would
project, and the seeded activity is marked annual recurring, so nothing is projected. The pace's figures
therefore do not move with the date, except the trips of `toBook`, because a trip counts once its last
flight is past. The seed has them for Gold alone, whose badge is `IMPOSSIBLE`, so no page shows them.
`scripts/seed-year.spec.js` checks the rest with the seed itself. The seed script writes the year it used to `.cloudflare/e2e-seed-year.txt`, and the test reads
that file instead of working the year out again, so a run that crosses midnight UTC on December 31
tests the year it seeded. **The day's lead is for that run** (card #134): the server has its own
today and drops the pace of a year that has ended, so on December 31 the seed is in the next year,
which the server paces on both sides of midnight because it has a flight. Nothing sets the server's
today, so there is nothing to keep out of a build. The test requires that year's section on each page. On `/years` it also
requires `10,700.6`, a figure only the seed produces, and it opens `/years` at the seed's year,
`/years/<seed year>`, because `/years` goes to today's year. On `/pace` it requires Silver's
date, `as of <seed year>-04-17`, and its margin, `Safety margin: 78%`, which only the seed's rows
give, so a database the seed did not reach fails. It does not count an overflow
that `overflow-x: clip` or an inner scroller hides, because only the page's own sideways scroll is
the guard's test. The date makes the guard fail only when no year from today on has thresholds, which means
`/pace` would show nothing, and its message names the activity year to add to
`src/lib/qualification-years.json`. CI runs the guard before the build, and its `CI` check fails with it.

**The computer pages** (v1.08, card #190). Only `/pace` and `/years` are for a phone (Terry,
2026-12-18). Every page under `/flights`, `/activity`, `/tickets` and `/export`, the lists, the
forms, the import and the export included, is for a computer, and a window narrower than 1024 CSS
pixels, 64rem, the width at which `/years` shows its computer-only parts, shows only its heading,
the line `This page is for a computer.` and a link `Go to Pace` to `/pace`, in v1.02's design, in
place of its table or form. The rest of the page is `display: none`, so that it is not shown, not
reached by the keyboard and not read by a screen reader. From 1024 pixels the page is as it was, with
no line. The `+layout.svelte` of each of the four folders draws its pages inside
`src/lib/components/ComputerPage.svelte`, so that a page added there later gets the same, and the
page keeps its own `h1`, which is the one heading shown. A page whose load failed shows its error
message in place of the line. `e2e/computer-pages.e2e.ts` opens every page of `PATHS` in
`scripts/page-paths.js` except those two, in both schemes: at 402 pixels it requires the heading, the
line and the link and nothing else, to the eye, the keyboard and the accessibility tree, a link to
`/pace` and no sideways scroll, also with the text at 150% at 402 and at 125% at 320; at 1280 it
requires the page and no line. `npm run contrast` judges the heading, the line and the link of each
such page at 402 pixels, in both schemes, and fails when it did not judge one. A delete dialog opens
only at a computer's width, because the button that opens it is not on a phone.
`e2e/pace-rows.e2e.ts` runs with the phone guard under `npm run e2e`, in WebKit against `npm run dev`, and fails when the years on `/pace` come out of their rows at 1024 pixels and wider (card #124), each tier's badge and line included, with a year that has no line for a tier beside one that has (card #141).
`e2e/pace-bar.e2e.ts` runs with them, on the pace bar, `src/lib/components/PaceBar.svelte` (v1.04), which
`/years` draws, but it mounts the component itself, with fictional figures that a year need not have. At 320, 402 and 1280 pixels,
with the text at 100% and at 200%, and at each scale of the bar, it fails when the labels of the bar's two
marks overlap or leave the bar, when a mark is drawn through its own label, when the bar or a swatch of
the key has no size, when a fill is not as tall as the bar, when a fill or a mark is not where its share puts it, or when the page
scrolls sideways.
`e2e/years-bar.e2e.ts` runs with them, on the bars of `/years` (card #155), with fictional years that
have each badge, a tier met by its combined path, a tier with no PQP, a threshold of zero, a finished year
and one with no thresholds. At 402 and 1280 pixels it fails when a tier has a bar and should have none, or
none and should have one, when what a screen reader is given of a tier is not its badge, its line and then the
bar's text, when the bar is not under them at the tier's left edge, over the detail and as wide as
the year up to 640 pixels, and, at 320 and 402 pixels with the text at 100% and at 200%, when the page scrolls
sideways. It also fails when the seed year does not show Silver's bar, which the contrast check judges with
the bar of its own fictional year.
`e2e/years-sum.e2e.ts` runs with them, on fictional years of each kind at 402 and 1280 pixels (card
#143). It fails when the numbers of a list on `/years` are not level at their right edges or are moved
by the words after them, when a digit of one is not at the same place as the digit above it or any other
text on the page is in tabular figures (card #146), when a number such as `3,999.9` breaks over two lines at 402 pixels with 175%
text, when a tier is not drawn exactly as `/pace` draws it, when the year's label is painted anywhere
but in the dropdown, by the pixels, or its hidden heading is missing or takes room, when the year's text
does not start at the dropdown's left edge (card #145), and when what a screen reader is given of a
year, in whole and in order, is not what the test lists. It also fails when the United-operated
flights are not drawn once between the totals and the rule over Silver, at 1024 and 1280 pixels, or
leave anything behind at 402 and 1023 (card #147).
`e2e/years-projection.e2e.ts` runs with them, on the projected PQP of `/years` (card #154), with fictional
years that have both projected lines, one, or none. At 1280 and 1024 pixels, and with 200% text, it
fails when the numbers shown do not add up, when their right edges are not level, when a number breaks
or anything but the numbers is in tabular figures, when the rule above the last row is not under both the
labels and the numbers, or when the list is not between the United-operated flights and the rule over
Silver. At 320, 402 and 1023 pixels it fails when the page differs by a pixel from the page without the list.
`e2e/years-to-book.e2e.ts` runs with them, on what is to book under a tier of `/years` (cards #164 and #166),
with fictional years that have each badge, and a list of three rows, two, one or none. At 1024 and 1280 pixels,
with the text at 100% and at 200%, it fails when any tier but a `FLY MORE` or an `ON PACE` one has the list, or
one with nothing to book, when its words are not the ones above, `reach` under the first and `stay` under the
second, when the counts are not level at their right edges or are not in tabular figures,
when the words after them do not start level, when the list is not between the bar and the detail, or when
the page scrolls sideways. It fails too when a screen reader is not given the heading and each row as terms. At
402 and 1023 pixels, at both text sizes, it fails when the page differs by a pixel from the page without
the list, or scrolls sideways.

**The contrast check** (card #114) fails when any text on any page is below WCAG 2.x AAA contrast,
in either scheme (AGENTS.md, Look and feel).

- **`scripts/check-contrast.js`** (`npm run contrast`) starts Vite's dev server on a free port, which
  needs no Access token, and opens in WebKit every page in `PATHS` of `scripts/page-paths.js`, which
  the shell check imports too, then `/years` on a fictional year, a missing flight's 404 page and `/flights`
  with its delete dialog open. The seed has nothing to project and no `FLY MORE` tier, so the fictional year,
  served in place of the years API's answer, shows what is to book under an `ON PACE` and a `FLY MORE` tier, the
  projected PQP and a bar's projected share (cards #164 and #166), and at 1280 pixels the check fails
  unless it judged each of their texts.
  A new page MUST be added to `PATHS`, so that both checks visit it. Each page is checked in
  both schemes, set by `data-theme` on the html element and by the stored choice `mdt-theme`, at the
  phone's 402 by 874 and at 1280 by 800, once it is stable: the footer's `Latest backup:` line is
  visible, no `mdt-loading` class remains, the network is idle and the fonts have loaded. A run fails
  unless the page drew its own `h1`, from `HEADINGS` in the check, where a new page's heading MUST be
  added. It fails if the root error page drew in its place, which only the 404 target MUST do, and if
  it did not judge the footer line, or for the dialog any text in the dialog, so that a page the check
  did not see cannot pass.
- **It judges every visible text** against what it is drawn on: each text node, each control's value
  or placeholder, a select's chosen option, a file input's button, generated content and a list's
  numbers. The text's colour is the one WebKit paints with (`-webkit-text-fill-color`, a stroke, or
  its shadow when its fill is transparent). What it sits on is found at three points along each line,
  scrolled into view: every ancestor's background that covers the point, every element the browser's
  hit test finds painted between them or over the text, each with its opacity, down to the page's
  background and the browser's canvas; a modal dialog sits on its `::backdrop`. Elements whose own
  styles turn `pointer-events` off are found too. The threshold is 7:1, or 4.5:1 for 24px, or 18.66px and bold, text, and text
  under a `transform`, `scale` or `zoom` gets no large-text allowance. Transparent text with no stroke
  or shadow is judged at 1:1, so it fails.
- **Text MUST sit on a solid fill** (AGENTS.md, Look and feel), so what the check cannot judge from
  styles fails it as "cannot be judged", saying why and naming that rule: a gradient or background
  image, an image, video, canvas or SVG painted under or over the text, a `filter`,
  `backdrop-filter`, `mix-blend-mode` or mask on an ancestor, `background-clip: text`, an inset
  `box-shadow`, a `::before` or `::after` that paints a background, border image or shadow on the
  text's ancestors or on an element at its point, and generated text positioned away from its
  element. An SVG graphic that holds no text is outside the rule.
- **It leaves out**, and counts in its summary, text that no one can see (`display: none`,
  `visibility: hidden`, `opacity: 0`, clipped away by an ancestor as visually hidden text is, covered
  by an opaque element, or off the page's top or left edge), text in an SVG, which `FlightChecks`
  covers in its own spec, and text behind an open modal dialog, which is inert.
- **A failure names** the page, scheme, width, the text cut to 30 characters, both colours as drawn
  and the ratio. It ends with a summary of the texts, runs and distinct colour pairs it judged.
- **It is first shown to fail.** Before the pages, it measures a fixture of one known failure,
  `#ffffff` on `#2e7d32` at 5.13:1, and stops if that is not found. `scripts/check-contrast.spec.js`
  runs the same measurement in WebKit on fixtures built to fool it (a translucent background over a
  dark page, `opacity` on an ancestor, transparent and overridden text colours, gradients, images,
  positioned elements, striped rows, pseudo-elements and inset shadows, `pointer-events` turned off,
  a modal dialog, placeholders, generated content, scaled text, and text below the fold or scrolled
  out of a container), and checks the judgement that a run saw its page, so `npm test` needs WebKit, installed once
  with `npx playwright install --with-deps webkit`. CI installs it before the tests and runs the check
  after the phone guard.

Every push to `main`, and a manual dispatch of the Deploy workflow from `main`, runs
[`deploy.yml`](.github/workflows/deploy.yml). It runs CI's checks by calling `ci.yml`, builds with
`cf build`, applies the migrations to the remote D1 database, deploys that build with
`cf deploy --prebuilt`, which also uploads the Worker secret `ACCESS_EXPORT_CLIENT_ID` from the
`production` environment's secret of that name and attaches the custom domain in
`custom-domain.json` to the Worker as a Workers Custom Domain, not a route, and turns the Worker's
`workers.dev` route and preview URLs off, as `cloudflare.config.ts` sets them (card #94). It then
checks, through the API, that the `workers.dev` route and preview URLs are off (both `enabled` and
`previews_enabled` present and false on the Worker's subdomain endpoint), that the custom domain is
attached to the Worker, and that the custom domain, the JSON export's path included, answers a
request with no Access login by redirecting to Access. Deploy sends no request to the
`workers.dev` hostname: a Deploy can run before Provision has taken Access off that hostname, and
then a request with no login gets Access's redirect whether or not a Worker is behind it, so it
would prove nothing. Provision gives that proof by a request with no credentials, after its Access
writes. The run fails before it changes anything if that Client ID is missing or malformed, if
`custom-domain.json` does not say the domain is attached or
`cloudflare.config.ts` does not attach exactly that domain, if the main Access application (the one
whose AUD tag is `ACCESS_AUD`) does not cover the whole custom domain or has a policy that is not
Allow or has an Everyone rule, or if the custom domain is attached to another Worker, so the custom
domain is never served without Access in front of it. `cf deploy` with no terminal overrides
another Worker's claim on a hostname, which is why that last check matters. The checks after the
deploy only read, so they run even when the deploy fails partway, and a red run still shows
whether the custom domain answers through Access and the `workers.dev` route is off. The
Worker's own 403 fails the run too, because it means Access does not cover the hostname. Access
answers before the Worker runs, so a green run shows that Access is in front of the route, not that
the new code serves requests; that takes a signed-in browser. A migration reaches the remote
database before the code that needs it, and a deploy can fail after it, so every migration MUST keep working with the code already deployed. Two
deploys never run at once, and none is cancelled once it starts.

The Cloudflare resources themselves come from
[`provision.yml`](.github/workflows/provision.yml), which runs only by a manual dispatch from
`main` and is safe to run again. Before it writes anything, it requires the Worker's `workers.dev`
route and preview URLs to be off, by the same subdomain endpoint that Deploy checks, with both keys
present and false; otherwise it fails, writing nothing, and says to run Deploy from `main` first,
because it takes Access off that hostname (card #94). It finds or creates the D1 database, the
reusable Access policy that allows Terry's email, and the main self-hosted Access application,
which covers the whole of the custom domain `statustracker.sixbuckssolutions.com` (card #91) alone,
with Google as its only login. Card #94 turned the Worker's `workers.dev` route off before Access stopped covering that
hostname, so that it was never served without Access in front of it. For the export
(v0.08, card #76) it also finds the Access service token whose Client ID is the `production`
environment's secret `ACCESS_EXPORT_CLIENT_ID`, and fails unless exactly one token matches. It then
keeps a second reusable policy, Service Auth for that token alone, and a second self-hosted
application, "Mileage Dollar Tracker export", on the paths `/api/*/export` and `/api/*/export/*` of
the custom domain.
That application has both policies, Terry's email and the service token, and the same Google login.
Access answers a request with the more specific application. A wildcard in the middle of an
Access path spans more than one segment, and a path's children inherit its rules, so Access lets
the token through to the Worker on any path under `/api/` that ends in `/export`, such as
`/api/2026-12-11/flights/export`, on anything under such a path, and possibly on a near miss such
as `/api/x/exports`. It refuses the token on every other path. The Worker is the exact limit: its
own check (card #79) admits the token only on the three export paths of the API date it serves.
The export's application MUST NOT be given a Service Auth policy that admits an mTLS
certificate, or any policy but the two above, by provision.yml or by hand. The Worker tells the
service token apart only by its empty subject and its Client ID in `common_name`, which a
certificate's common name could equal (`src/lib/server/access.ts`).
The workflow treats all four alike, the email policy, the main application, the export's policy and
the export's application (card #82): it creates each when it is missing, and otherwise compares the
settings it sets with the stored ones, using `scripts/access-settings-diff.jq`, and changes it only
when one differs. For each it logs "Created", "Updated" or "Unchanged", and the job summary's table
gives the same word. An update also logs the names of the settings that differed, such as
`destinations` or `session_duration`, and never their values, because the email policy's settings
hold Terry's email. A second run on unchanged settings therefore logs "Unchanged" for every
application and policy, and an "Updated" means a setting had changed, such as by hand in the
dashboard, and the run put it back. An update keeps the application's AUD tag. The hostnames the two
applications cover are one list in the workflow, and the compare treats each application's
destinations as a set, so a hostname is added or removed in that one place. A setting the workflow
does not send, such as CORS headers, is not compared, so it is left as it is unless another setting
differs, in which case the PUT resets it to Cloudflare's default. A path override on a destination,
which would make that path public, counts as a difference, and the run fails if one remains after
its write. After each application's write, the run requires its AUD tag to be the one it had
before, reading it back after an update, and to be the one `cloudflare.config.ts` records, and fails
otherwise, because the Worker accepts only those AUD tags. It never creates an application whose
AUD tag `cloudflare.config.ts` records (read by `scripts/recorded-auds.js`): such an application
exists, so a lookup that misses it, such as after a rename by hand, fails the run instead of
creating a second one with a new tag. Both applications are looked up, and both recorded tags
required, before anything in Access is written. It prints both AUD tags, which are not secrets, and checks
with the service token that an export path gets past Access and that `/pace` and a non-export API
path do not. Last, after its Access writes, it requires the Worker's `workers.dev` hostname, which
it reads from the Worker's record in the API, to answer requests with no credentials, to `/` and to
`/api/2000-01-01/flights/export`, with the answer Cloudflare's edge sends for a `workers.dev`
hostname that no Worker serves (`scripts/check-workers-dev-gone.js`). That answer has two forms, and
compression picks between them, as observed on 2026-12-13. A client that sends no `Accept-Encoding`
header, as curl does by default, gets error 1042 as a 404 of `text/plain`, `error code: 1042`. A
client that accepts gzip, br or zstd, as Node's fetch always does, gets Cloudflare's `workers.dev`
not-found page, which Cloudflare's docs do not describe. The page passes only as exactly a 404 of
`text/html` with no `Cf-Access-Aud` header and all three of its title "Page not found", its heading
"There is nothing here yet" and its favicon from `workers.cloudflare.com`, and a spec requires that
nothing under `src/` contains any of those three. A redirect to Access or any other answer from
Access, an answer from the Worker, no answer at all, and a status of 500, 502 to 504, 520 to 524 or
530 without Cloudflare's answer are retried for up to 3 minutes on each path, because an Access
change takes a moment to reach the edge, and then fail; any other answer fails at once, naming
Cloudflare's error code when it carries one. That check sends no credentials of any kind. The
workflow MUST NOT print the Client ID or the Client Secret, which come from the `production`
environment's secrets `ACCESS_EXPORT_CLIENT_ID` and `ACCESS_EXPORT_CLIENT_SECRET`.

The custom domain is set in one place, `custom-domain.json` at the root of the repository, which
`provision.yml` and `deploy.yml` read with `jq`, and `cloudflare.config.ts` and the scripts read as
JSON (the scripts through `scripts/app-hosts.js`); it MUST NOT be written into any other code or
configuration, and a spec fails if it is. Its `attached` says whether `cloudflare.config.ts`
attaches the custom domain to the Worker. Provision's service token checks run on the custom domain
alone, and the Workers custom domains API (`GET /workers/domains`, asked for that one hostname) MUST
say it is attached to the Worker and enabled: a custom domain detached or disabled by hand, a failed
call, an answer of an unexpected shape, or the custom domain attached to another Worker fails the
run before any Access setting changes. `scripts/check-export-access.js` sends the service token only
to the custom domain, and refuses any other hostname. For the custom domain,
Terry gave the Cloudflare token Zone > Zone > Read and Zone > Workers Routes > Edit on the zone
`sixbuckssolutions.com` alone (card #89), which the deploy needs to attach the domain;
`provision.yml` reads nothing from the zone but the custom domain's own Workers custom domain
record. No step lists or prints any other hostname or record of that zone, whose records belong to
Terry's mail and other projects.

[`export-check.yml`](.github/workflows/export-check.yml) runs only by a manual dispatch from `main`
(card #79), against the custom domain in `custom-domain.json` (card #91), and reads no Cloudflare
token. `scripts/check-export.js` sends the service token only to the custom domain, never to the
`workers.dev` hostname. With the service token, it requires the JSON export of the served date to
be a 200 of JSON, the token to be refused on `/api/<date>/flights` by the main Access application,
and the token to be refused by the Worker's own check on `/api/<date>/flights/export` and on the export with a
query string, both of which Access lets it through to. It also requires the export with no
credentials to be redirected to Access. It prints only each path, its status, the number of flights
and of activity rows and the export's size in bytes; the export stays in the script's memory and is
never printed, written to a file, uploaded or cached.

The local D1 database lives in `.cloudflare/state/`, which `.gitignore` excludes, and
`npm run db:migrate:local` is safe to run again. The database id is set only in `cloudflare.config.ts`,
and `npm run db:migrate:local` and the deploy workflow read it from there. The local database is
keyed on the same id as the remote one, but it is a separate copy that never touches the remote.

Every migration after the first MUST insert its own row into `schema_version`, with the next version
number, so that the page shows the version the database is really at.

`npm run dev` runs the app's server code in Node, with Cloudflare's bindings supplied by workerd.
Code that works in Node but not on Workers shows up only in `npm run preview` or after a deploy, so
a change to server code SHOULD be tried in `npm run preview` before it is merged.

`npm run dev` skips the Access token check, because no Access sits in front of it, and treats every
request as the fictional user `dev@example.invalid`. The bypass is chosen on SvelteKit's `dev` flag
from `$app/env`, which only `vite dev` sets, and MUST NOT be chosen on `import.meta.env.DEV`, which
follows `NODE_ENV`. `npm run preview` does not skip the check: `vite build` leaves the bypass out,
whatever `NODE_ENV` says, so the built Worker MUST answer 403 to any request without a valid token.
`npm run dev`, `npm run preview` and the tests warn that the Worker secret `ACCESS_EXPORT_CLIENT_ID`
is missing. That is expected: with no Client ID the Worker admits no service token, and a local
`.dev.vars` MUST NOT be given the real one.

The check runs in SvelteKit's `handle` hook, so it covers every page and endpoint. It
does not cover static files (`static/`, `/_app/immutable/*`, `/_app/version.json`) or prerendered
pages, which the Worker serves before SvelteKit runs. In production, Access in front of the Worker
covers them.

**Pages are drawn in the browser** (epic v1.1, card #97). `src/routes/+layout.ts` turns server-side
rendering off for every page and prerenders none, and every other route module MUST NOT turn it on,
and MUST NOT set `prerender` to anything but `false`, which `src/routes/layout.spec.ts` checks. Every page's address
therefore still reaches the Worker and its Access check, and the Worker answers it with the app shell
alone, which carries no personal data; the browser then loads the page's data and draws the page.
No page has a server load (a `+page.server.ts` or a `+layout.server.ts`), so no page reads D1
except through the API, and `src/routes/no-server-load.spec.ts` fails if one is added. A universal `load` that
reads the API MUST do it through `readJson` in `src/lib/api-client.ts`, with the `fetch` SvelteKit
gives the `load` and a path from `src/lib/api.ts`, so that a read and a write read an answer the
same way. It throws SvelteKit's `error` with a message for every answer but a 200 of JSON, a 404
with the caller's own message such as "Flight not found.", and the root `+error.svelte` shows it,
so a failure never leaves a blank page. The one `load` that catches that `error` is the root
layout's in `src/routes/+layout.ts`, which reads the status read for the footer (card #98): a
status read that fails in any way gives the footer `Schema version unavailable: The app's status
could not be read. Reload the page to try again.` and `Latest backup: unknown`, so the page and the
error page still draw, because an error thrown from the root layout's load would replace them.
Because the shell is sent before any data is read, a page answers 200 even for a row that does
not exist, and the page then shows the 404 and its message. `scripts/check-pages-405.js` still
gets 405 from every page, and the dev server logs SvelteKit's `form_action_error_without_ssr`
warning for each of its POSTs, which does not change the result.

**After a deploy** (card #70), a tab opened before it learns of the new version and moves to it on
the next link. Each build has a new version name, SvelteKit's default of a timestamp taken when the
build runs, and `/_app/version.json` holds only that name and no personal data. SvelteKit 3.5.2
sends the `x-sveltekit-version` header only on a data (`__data.json`), form action or remote
function response (`with_version_header` in `runtime/server/utils.js`), and the browser reads it
only on those responses. A `__data.json` request is made only for a server load (`load_data` in
`runtime/client/client.js`, called when a server node is invalid, or by `load_root_error_page`
when the app has a server load, `__SVELTEKIT_HAS_SERVER_LOAD__`), and an `/api/...` call is a plain
`fetch` that carries no such header. With no server load and no form action, no response the app
makes carries the header, so a tab learns of a new version only by `updated.check()`, which fetches
`version.json`. It runs when the tab regains focus or becomes visible (the `focus` and
`visibilitychange` listeners of `runtime/client/client.js`), every five minutes (`version.pollInterval`
in `vite.config.ts`, from `VERSION_POLL_INTERVAL_MS` in `src/lib/new-version.ts`, which
`runtime/app/state/client.svelte.js` polls; this project has no `svelte.config.js`), when a
navigation ends on a page with status 400 or above, and when a load throws an error that is not an
HTTP error (both in `runtime/client/client.js`). In this app, following a link to a missing flight
ends on a 404 page, so it fetches `version.json` too. While the Access sign-in has expired the
check fails quietly, with a CORS error in the console at each poll and each focus or visibility
check, `updated` stays false and nothing is lost.

Once a newer version is known, the layout shows a notice with a Reload button, and every link
followed, and every `goto`, loads the new version as a full page load. SvelteKit falls back to a
full page load by itself only when a page fails to load, so the layout's `beforeNavigate` does it
for every link and cancels SvelteKit's own navigation. The save handlers' `onSaved` then waits on
`holdIfLeaving`, which never resolves once that full load has started, so that Save stays disabled
until the new page arrives and a second click cannot send the write again. A tab that is open and
idle MUST NOT reload by itself, because it may hold an import preview or an unsaved form. A link
followed while a save is in flight after a deploy can abort that save's request, as in any
multi-page app. A deploy that changes the API only additively keeps the API's date, so a save from
an old tab still works; after one that changes the date, an old tab's add, edit, delete and import
get a 404 whose problem `type` is `urn:mileage-dollar-tracker:problem:unserved-api-version`
(`UNSERVED_VERSION_TYPE` in `src/lib/api.ts`, sent by `src/routes/api/[...rest]/+server.ts` for any
date-shaped version the app does not serve), and `src/lib/api-client.ts` reads that `type` and shows
"This app was updated. Reload the page and try again." instead of saying that the flight or PQP
activity row no longer exists (card #71). The `type` is a contract with every tab already open, so
it MUST NOT change, and every later API date MUST keep sending it. A tab opened before the deploy
that added it still says "no longer exists" when a later deploy retires the date, which is accepted,
and is why that deploy came first.

### Schemes and the loading rule

The app has a dark and a light scheme, dark by default (card #113, epic v1.02).

- **The scheme** is the html element's `data-theme` attribute, `dark` or `light`. With no attribute
  the page MUST draw dark.
- **The choice** is kept in the browser's `localStorage` under `mdt-theme`, as `light` or `dark`.
  Anything else, no value, or a `localStorage` that throws, as in some private windows, means dark.
  It holds no personal data.
- **The toggle**, `src/lib/components/ThemeToggle.svelte`, is one 44 by 44 pixel button in the
  header that shows an icon, an inline SVG in the header's text colour: a sun while the page is dark
  and a crescent moon while it is light (card #127). Its name, by `aria-label` and `title`, is the
  scheme it switches to, `Switch to light` or `Switch to dark`, so it has no `aria-pressed`. A click
  stores `mdt-theme` at once, so that a reload keeps it, and cross-fades the whole page into the
  other scheme over 200 ms (`FADE_MS`) with an ease curve, by a view transition
  (`document.startViewTransition`, timed on `::view-transition-old(root)` and
  `::view-transition-new(root)` in the global stylesheet), with no reload. `data-theme` changes in
  the transition's update callback, which the browser runs at its next frame, once it has taken its
  picture of the old page and before the fade's first frame. A click or key press during the
  cross-fade changes the scheme at once and ends the cross-fade, so the last one wins. WebKit sends
  a press or a click during a view transition to the html element, so while the toggle's cross-fade
  runs, capture-phase listeners on the window pass a click inside the toggle's box to it. A press on
  the toggle that starts during the cross-fade and is released after it keeps them until its click,
  so that it changes the scheme once too, and one that is released off the toggle or cancelled
  changes nothing and removes them (card #140). The icon has `pointer-events: none`, because a press
  on an icon that the redraw has since replaced is lost. Without these two measures desktop Chromium
  loses such presses as WebKit does. In a browser
  without the API, under `prefers-reduced-motion: reduce`, and while the page is still hidden by
  `mdt-loading` or fading in, the scheme changes at once. Nothing else starts a transition: not a page load,
  a navigation, or a check that sets `data-theme` itself.
- **Before anything paints**, the second inline script in `src/app.html`, after the ES2025 check,
  reads `mdt-theme`, sets `data-theme` and adds the class `mdt-loading` to the html element. An
  inline style before it, `mdt-first-paint`, draws the html element's background in the scheme's
  page colour, dark with no attribute, and hides the body while the class is on, so the first
  frame is never the browser's white canvas, even before the app's stylesheet arrives. That style
  carries no personal data and MUST be allowed by hash if a Content Security Policy is ever set,
  and its two backgrounds MUST match `--mdt-page` in `src/lib/styles/global.css`, which
  `src/app-scheme.spec.ts` checks. The script keeps the ES2025 check's rules: plain ES5, no
  personal data, and allowed by hash if a Content Security Policy is ever set. In a browser the
  check refuses, the script does nothing, so the refusal shows, and with JavaScript off it never
  runs, so nothing is hidden. The no-JavaScript notice is in `src/app.html` itself, because with server-side
  rendering off no component is drawn without JavaScript.
- **The page is stable**, and the class comes off, once the root layout and its first page, or the
  error page, have drawn with their data, and Inter has loaded (`revealWhenStable` in
  `src/lib/scheme.ts`, called from the root layout's `onMount`). The inline script also removes the
  class after 3 seconds whatever happens, so that a failed font, a hung read or an app script that
  never loads cannot leave the page hidden. The class MUST NOT be added again after the first
  reveal, so a later navigation never hides the page; SvelteKit keeps the old page until the new
  one's loads end. When the class comes off, by the reveal or the fallback, the body fades in from
  transparent to opaque over 200 ms (`FADE_MS`) with an ease-out curve, once for a page load
  (card #123). The fade is a CSS animation on the body under `html[data-theme]:not(.mdt-loading)`,
  in the first-paint style and again in the global stylesheet. A CSS animation starts only when its
  name comes to apply, so a scheme change, a navigation inside the app or the new-version notice
  cannot start it again. Only the body fades, on the html element's background, so the page colour
  never does. Under `prefers-reduced-motion: reduce` it lasts no time, though turning that setting off
  within 200 ms of the reveal lets the rest of the fade run. With JavaScript off, or in a
  browser the ES2025 check refuses, nothing sets `data-theme`, so nothing fades. Its keyframes set
  only the start, so it ends, or fails, on the body's own opacity, and no script cleans up. Every
  check that reads a page once it is stable waits for `pageIsSettled` in `src/lib/scheme.ts`, which
  stays false until the fade has ended, and while a view transition, the toggle's cross-fade, is under
  way.

`src/app-scheme.spec.ts` runs the inline script for each stored value, a throwing `localStorage`
and a refused browser, and `src/lib/scheme.spec.ts` and
`src/lib/components/theme-toggle.spec.ts` test the reveal and the toggle. `src/lib/scheme.spec.ts`
also requires the family the reveal waits for, in `PAGE_FONT`, to be the one the global stylesheet's
`@font-face` declares, because `document.fonts.ready` would wait for the real face whatever
`PAGE_FONT` named, so no other test would fail on a wrong name (card #120). `e2e/schemes.e2e.ts`
runs with the phone guard under `npm run e2e`, in WebKit against `npm run dev`. With a stored
`light`, it requires `data-theme` and `mdt-loading` to be set before the body or any stylesheet is
in the document, and every frame before the reveal to draw the html element on the light page
colour, `#ffffff`, or on the dark one, `#0b1424`, with no choice stored. With the status read held
back so that an early reveal would have frames to show in, it requires the class to stay on in every
frame until the footer's `Latest backup:` line has drawn, and the one call that takes it off to come
after that line; with the Inter file held back past the status read, it requires the class to stay
on until Inter has loaded; and with the years read held back, it requires a later navigation not to
hide the page again. It also checks the error page, the 3-second fallback with every script blocked, measured in
the page, the toggle (its icon, name, size and contrast in each scheme, the choice stored at once,
the cross-fade under way just after a click and settled after it, a real mouse click and a key
press during it, a press held past its end, dragged off the toggle or cancelled, a touch, a click
elsewhere left alone, the listeners removed, and no transition under
reduced motion, without the API, during the fade-in, on load, on a navigation or when a check sets
the scheme), a refused browser and a browser with JavaScript off, and requires every
page's raw HTML, fetched with no JavaScript, to carry the no-JavaScript notice inside `<noscript>`.
The colours inside the page are the global stylesheet's, and the contrast check covers them.

The fade's tests count how many fades started and compare the fade's start time in each frame, and a
failure names both (card #157). WebKit runs the fade off the page's main thread, and once the fade's
200 ms are up, and until WebKit has handled the end of the animation, a script that reads the body's
opacity gets the value of the fade's first frame again, such as 0.03, though the fade did not
restart. The tests MUST NOT judge an opacity read in that gap. A fall in the opacity at any other
time is a fault, even with one start. The test's one failure, on 2026-12-17, fits that reading, and
no load tried since restarted the fade. Two more tests hold the judgement to it: one restarts the
fade on purpose and requires the fault, and one holds the page's thread past the fade's end and
requires none. The main test holds back the 3-second fallback and watches for about 2 seconds after
the reveal. Another lets the fallback run after the app's own reveal, watches until 400 ms after it,
and requires one fade. No test of the fade watches for longer. All of this was found in Playwright's WebKit on
Linux, and no real iPhone was tried.

### Backups

The Worker backs up the database once a day (card #75), so that a bad import or a mistaken delete
can be undone past D1's Time Travel window of 30 days, and so that a restore can be tried on a
scratch database, which Time Travel cannot do because it restores only in place.

- **When:** the cron trigger in `cloudflare.config.ts`, `17 9 * * *`, which is 9:17am UTC: night in
  every US time zone, and off the hour, when cron triggers are busiest.
- **What:** every row, with every column, of every table in the database except SQLite's own
  (`sqlite_*`), D1's (`_cf_*`) and `d1_migrations`, which `cf d1 migrations apply` keeps, so the
  `tickets` table and the flights' `ticket_id` are in it (card #182; a test restores them). The tables
  are found when the backup runs, so a table a later migration adds is backed up with no code
  change. The rows are read in one D1 batch, which D1 runs as one transaction, and that batch
  reads the list of tables again first: if a migration changed the schema after the backup was
  planned, the run fails rather than write a backup that misses the change.
- **Where:** one object per run in the R2 bucket `mileage-dollar-tracker-backups`, bound as
  `BACKUPS`, named by the run's UTC time, such as `backups/2099-01-01T09-17-00Z.json`. After each
  successful write, every backup but the newest 90 is deleted. A run whose read fails writes
  nothing and deletes nothing. A run that fails after its write, such as when the list or a delete
  fails, keeps the new backup and deletes nothing more. Either way it shows as failed in the
  Worker's logs.
- **Format:** `src/lib/server/backup-format.ts`, which has no imports, so that the Worker and the
  restore drill (card #78) share it. It describes the format in full: the schema version, then
  each table's SQL, columns and rows ordered by primary key, with each value's SQLite storage
  class kept, in a canonical JSON form whose SHA-256 is the backup's checksum. The same database
  gives the same bytes and checksum, apart from the time taken.
- **Seeing that it runs:** the foot of every page shows the latest backup's date and time, such as
  `Latest backup: 2099-01-02 2:05am UTC`, `Latest backup: none` before the first, or `Latest backup:
  unknown` when R2 cannot be read or the newest object's name is not a real time. A date and time
  that stop moving mean the cron has stopped, and when the newest backup is more than 2 days older
  than the request, the footer says so in plain text after the time: `Latest backup: 2099-01-02
  2:05am UTC. Backups have stopped: the latest is more than 2 days old.` Exactly 2 days is no
  warning. The limit is `MAX_AGE_MS` in `src/lib/server/backup-format.ts`, which the restore drill
  uses too, and the age comes from the full time in the object's name, not its date. A newest backup
  whose time is more than 5 minutes after the request's is dated in the future, as the restore drill
  counts it, and the footer says so in plain text after the time: `Latest backup: 2099-01-02 2:05am
  UTC. Its time is in the future, so the restore drill would refuse it.` Exactly 5 minutes ahead is
  no warning. The footer reads the status read above, so these states are its `current`, `stale` and
  `future`, and the date and the time of day are the UTC ones of `takenAt`, the time as `h:mm` and
  `am` or `pm` with no leading zero, so midnight is `12:00am` and noon is `12:00pm`. If the status
  read cannot be read at all, the footer says `Schema version unavailable: The app's status could
  not be read. Reload the page to try again.` and `Latest backup: unknown`. If the server could not
  read the schema version, which the status read says with a null, the footer says `Schema version
  unavailable: The server could not read it.` and shows the backup as usual. The time comes from the
  newest object's name; no page reads a backup's contents.

The rules, which `AGENTS.md`'s Privacy section also states:

- **A backup MUST NOT reach GitHub**: not the repository, a workflow's log, an artifact or a cache.
  The restore drill below is the only workflow that reads an object from the bucket, and CI's check
  runs against local R2 with no real data and prints only a name and a size.
- **The bucket MUST stay private.** `deploy.yml` creates it when it is missing, before the deploy,
  with `scripts/ensure-backup-bucket.sh`. R2 creates a bucket with its r2.dev URL off and no custom
  domain, and nothing in this repository turns either on. If the script finds either, it turns the
  r2.dev URL off and removes every custom domain, then fails the run, saying it found public access
  and closed it, so the deploy does not happen until someone has looked at how. If it cannot close
  them, it fails saying the bucket is public. No route serves a backup.
- **`@sveltejs/adapter-cloudflare` MUST stay pinned to an exact version in `package.json`.** The
  Worker exports `scheduled` beside SvelteKit's `fetch` through a wrapper around the adapter,
  `scripts/scheduled-adapter.ts`, which checks the adapter's entry before it wraps it and fails the
  build if that entry is not what it expects, so an upgrade comes in its own pull request. The
  `scheduled` entry, `src/scheduled.ts`, MUST import only `backup.ts` and `backup-format.ts`, and
  the build fails if its bundle holds any other module or imports anything, such as a Node
  built-in.

Under `npm run dev` and `npm run preview` the bucket is local, in `.cloudflare/state/`, and the
footer says `none` until a backup is taken. `npm run preview` serves the Local Explorer API on
`127.0.0.1`, through which `scripts/check-preview-backup.js` fires the handler.

**The restore drill** (card #78) proves that the newest backup restores. Dispatch the Restore drill
workflow ([`restore-drill.yml`](.github/workflows/restore-drill.yml)) from `main`, in the Actions
tab or with `gh workflow run restore-drill.yml --ref main`. It MUST NOT be dispatched until the
first cron run has written a backup, which the footer shows as a date and time; before then it
fails at its first step, writing nothing. It runs only on a dispatch, never two at once, and only from `main`,
because it names the `production` environment. Its steps, each a command of
`scripts/restore-drill.js`:

1. Picks the newest backup by its name, and fails if the bucket holds none or if it is more than 2
   days old, which means the cron has stopped. It downloads it to the runner's temporary directory
   and checks its format, canonical form and checksum with `parseBackup`.
2. Deletes a scratch database left by an earlier run, then creates the D1 database
   `mileage-dollar-tracker-restore-drill`. It passes the new id on as a step output, and records it
   in a file in its temporary directory, mode 0600.
3. Fails, writing nothing, unless the id it is given matches the create step's record. Applies the
   migrations up to the backup's schema version, and no later one. It builds the backup's
   `restoreStatements` in memory, in batches of at most 100 statements and 64 KiB, and POSTs each
   batch to D1's query API, which runs it as one batch; any failed batch fails the drill. It then
   dumps the scratch database with the backup's own reader. For a backup at schema version 10 or
   later it first checks the tickets (card #182): step 1 fails a backup with no `tickets` table, and
   this step fails, saying the restored tickets table does not hold the backup's rows, unless the
   table holds exactly the backup's rows, and prints only the number of tickets and of flights on a
   ticket. It then requires the two checksums to match, which covers every other table.
4. Always deletes the scratch database by the id that step 2 returned, and checks it is gone. Then
   it deletes its temporary directory, which holds the backup and every file made from it, and
   npm's debug logs.

A pass shows lines like these, with the fictional values here replaced by the real ones:

```
The newest backup is backups/2099-01-01T09-17-00Z.json.
It is 3 hours and 12 minutes old.
Downloaded it (5120 bytes). It is at schema version 6, and its checksum matches its content. Its tables:
  flights: 2 rows
  pqp_activity: 2 rows
  schema_version: 6 rows
Created the scratch database mileage-dollar-tracker-restore-drill, id 00000000-0000-4000-8000-000000000000.
Applied migrations 1 to 6 to the scratch database.
Loaded 10 rows in 1 batch of at most 100 statements.
Dumped the scratch database. Its tables:
  flights: 2 rows
  pqp_activity: 2 rows
  schema_version: 6 rows
The checksums match: the scratch database dumps to the backup's checksum.
Deleted the scratch database 00000000-0000-4000-8000-000000000000, and it is no longer listed.
Deleted the drill's temporary directory, which held the backup and every file made from it, and npm's debug logs.
```

The drill keeps AGENTS.md's Privacy rules:

- **Its log MUST show nothing from inside the backup.** It prints only the lines above: the
  backup's name and age, its schema version, each table's name and row count, whether the
  checksums match, and the scratch database's id, which is not secret. Table names are the
  schema's, which is in this repository, not data. Every `cf` call's output goes to a pipe and is
  never printed, because a failed query can echo the statements it ran, and nor are a load
  request's body, its answer's body or the API's error message; a failure prints a fixed message
  and at most an HTTP status and, for the load, the batch's number. On a mismatch it names only
  the tables whose checksums differ. The job uses no artifact and no cache of any kind.
- **The backup's rows MUST NOT be passed on any command line**, where the runner's process list, a
  wrapper's log or an error that echoes its arguments could keep them, and MUST NOT be written to
  any file but the downloaded backup. They reach D1 only in the bodies of POSTs to its query API,
  built in memory, with the token only in the `Authorization` header and never in a URL. `cf`
  never carries them. The drill runs `cf` from `node_modules` with node directly, never through
  `npx`, whose debug log in `~/.npm/_logs` records every command line. `cf` 1.0.0 writes no file of
  its own.
- **Each load request MUST stay inside D1's limits**
  ([D1 limits](https://developers.cloudflare.com/d1/platform/limits/)): a statement is at most
  100,000 bytes, and a request to the Cloudflare API must resolve in 30 seconds, for a whole batch.
  The drill sends at most 100 statements and 64 KiB in one request, so that a batch is under
  100,000 bytes even if counted as one statement, and gives up on a request after 25 seconds.
- **The scratch database MUST NOT be the production one.** Before each step that writes or deletes,
  the drill checks that its target's id is not the production database's id in
  `cloudflare.config.ts`, and that the database with that id is named
  `mileage-dollar-tracker-restore-drill`, which is not the production name. The final delete uses
  only the id that the create step returned, never a lookup by name, and deletes nothing, failing,
  when there is none. The leftover delete before the create, which has to find the leftover by
  name, deletes nothing if its id is the production id or if more than one database has that name.

`scripts/restore-drill.spec.ts` runs every step against a fake `cf`, a fake `fetch` and a fictional
backup made by `backup.ts`, which holds a distinctive marker of each storage class: TEXT, INTEGER,
REAL and BLOB. It checks that no value from the backup reaches the output, even when a fake error
echoes the statements, and that none is in any spawned command's arguments or any request's URL;
that the token is only ever in the `Authorization` header; that a backup of more than 100
statements goes in several batches, in order, with every row; that a failed, unsuccessful or
timed-out load request fails the drill, naming its batch; and that a load aimed at the production
id, or at an id other than the create step's record, sends nothing.

### The airport table

RFC 2119 keywords; the capitals are load-bearing.

The table in [`src/lib/airports-data.ts`](src/lib/airports-data.ts) comes from
[OurAirports](https://ourairports.com/data/)' `airports.csv`, which its author released into the
public domain, so it MAY be committed and used freely. It holds every airport with a three-letter
IATA code and a `scheduled_service` of `yes`, in every country, plus any airport named in
[`scripts/airport-extras.json`](scripts/airport-extras.json): 4,134 airports on 2026-12-09, about
120 KB gzipped. Each has its code, name, municipality, country, a size (large, medium or other,
which the search uses to list the busy airports first), and latitude and longitude cut to 4 decimal
places (about 11 metres). The table is bundled with the code, and the app MUST NOT read it from the
network at run time. `src/lib/airports.ts` serves it to the client and the Worker alike. The build
puts it in a chunk of its own, and only the pages that use it load that chunk: the flight list does
not.

**To update the table**, an agent MUST run the script, review the diff, and send it as a pull request,
and a deploy then carries it:

```sh
node scripts/build-airports.js --download   # Same as: npm run airports:build -- --download
```

The download goes to `data/ourairports/airports.csv`, which `.gitignore` excludes and which MUST NOT
be committed. To rebuild from a file already downloaded, run `npm run airports:build` (or pass a
path). The script MUST fail, and write nothing, on a duplicate code or a row it cannot read, and the
same input gives the same file byte for byte, sorted by code.

**To add an airport the filter leaves out**, such as one without scheduled service that a real flight used,
add its three-capital-letter code to `scripts/airport-extras.json`, a JSON array that starts empty,
and run the script. It fills in the details from the same `airports.csv`, and it fails if the code is
not in that file or the filter already includes it. Adding a code is a pull request.

### The qualification-year thresholds

RFC 2119 keywords; the capitals are load-bearing.

Each activity year's Silver and Gold thresholds are in
[`src/lib/qualification-years.json`](src/lib/qualification-years.json), and a threshold MUST NOT be
written in code. Each entry names the activity year, the status year it earns, which MUST be the
next one, United's page the values came from as an `https:` URL, the date they were checked
against it, and for every tier its PQP threshold in whole PQP, the minimum number of flights
operated by United or United Express, and, for a year that has one, the combined path of a lower
PQP and a PQF threshold. A year with no combined path MUST leave `combined` out.
[`src/lib/qualification-years.ts`](src/lib/qualification-years.ts) documents the format.

**To add or change a year**, an agent MUST take the values from United's own page, set the source
and the checked date, and send the change as a pull request; a deploy then carries it. The file is
checked whenever `vite.config.ts` loads, so `npm run dev`, `npm test` and `npm run build` fail on a
duplicate year, a missing, negative or fractional threshold, a tier that is not in `TIERS`, a field
the format does not have, a combined path's PQP that is not below the tier's PQP, or a missing
source, with a message naming the year and the field.

**To add a tier**, such as Platinum, an agent MUST add it to `TIERS` in
`src/lib/qualification-years.ts` and give its thresholds for every year in the file.

### Styles and the typeface

RFC 2119 keywords; the capitals are load-bearing.

The app's look (epic v1.02, card #112) comes from one global stylesheet,
[`src/lib/styles/global.css`](src/lib/styles/global.css), which the root layout imports once and
which MUST stay the only global stylesheet. It holds:

- **The palette**, as `--mdt-*` custom properties. The dark scheme's values are on `:root` and the
  light scheme's are under `:root[data-theme='light']`, so a page with no `data-theme` attribute is
  drawn dark, the default. The variables name a role, not a colour: `--mdt-page`, `--mdt-ink`,
  `--mdt-muted`, `--mdt-rule`, `--mdt-surface` (a dialog), `--mdt-stripe`, `--mdt-hover`,
  `--mdt-navy` (the header bar), `--mdt-tab` (a table's header row and a year's label),
  `--mdt-signal`, `--mdt-ok`, `--mdt-danger`, `--mdt-error`, `--mdt-link`, `--mdt-link-visited`,
  `--mdt-focus`, `--mdt-primary`, `--mdt-option-highlight` (a suggestion list's highlighted option),
the field colours, the flight checks' colours and the pace bar's (`--mdt-bar-flown`,
  `--mdt-bar-projected`, `--mdt-bar-track`, the empty bar, and `--mdt-bar-mark`). A fill that
  carries text has an `--mdt-on-*` partner for it, such as `--mdt-on-signal`. Every colour variable
  MUST be set in both schemes.
- **The type scale** (`--mdt-text-xs` to `--mdt-text-2xl`), the line heights and the spacing
  (`--mdt-space-1` to `--mdt-space-6`).
- **Base styles** for the body, headings, paragraphs, the footer, links (normal, visited and hover),
  a focus ring on everything the keyboard reaches, buttons (secondary unless they have the class
  `primary`, and `a.button` for a link drawn as a button), text fields and selects with their
  placeholders and disabled state, checkboxes, the file picker, tables (a header row on `--mdt-tab`
  and striped body rows) and `dialog`. The body has Inter's proportional figures. Only numbers that a
  reader compares down a column or a list have tabular ones (`font-variant-numeric: tabular-nums`), so
  that their digits line up: the number columns of the flight and activity lists and of the import
  preview (card #122), and on `/years` the numbers of the PQP sum, of the projected PQP and of each
  tier's `Needed` and `Earned` (card #146), and the trips to book (card #164).
  Each component sets them on the number
  itself, because with them Inter draws a hyphen at a figure's width, which would widen it in a date or a
  label.
- **The loading rule**, `html.mdt-loading body { visibility: hidden }`.

A component's scoped style MUST take its colours from these variables and MUST NOT write a colour of
its own; the colours that components written before v1.02 still carry are moved to the variables as
v1.02's second turn restyles each page. `--mdt-focus-on-navy` is the focus ring for anything focusable
on the header bar or a tab. A CSS framework or preprocessor MUST NOT be added.

[`src/lib/styles/global-css.spec.ts`](src/lib/styles/global-css.spec.ts) reads the palette from the
stylesheet and computes the WCAG 2.x contrast of every pair of a text colour and a background it is
drawn on, in both schemes, and fails below 7:1. It also holds the focus ring (`--mdt-focus` on the
page, a stripe, a surface and the hover colour, and `--mdt-focus-on-navy` on the header bar and a
tab), the field borders, and the pace bar's fills and marks against the page and the empty bar to 3:1,
and the flight checks to 7:1 against the page. It fails if signal
yellow is drawn as text, or if a colour literal is written in the stylesheet outside the two palette
blocks. A colour literal is a hex colour, a colour function (`rgb`, `rgba`, `hsl`, `hsla`, `hwb`,
`lab`, `lch`, `oklab`, `oklch`, `color` or `color-mix`) or a CSS named colour such as `gray`, found
in a declaration's value; `transparent`, `currentColor`, `inherit` and system colours such as
`CanvasText` are not. The same check covers the scoped rules that card #112 moved onto the palette,
listed in its `MOVED_RULES`: the icon buttons' hover and focus ring on `/flights` and `/activity`,
`.error` in the flight and activity forms, the airport input, the import page and both delete
dialogs, the `[aria-invalid='true']` border of the forms and the airport input, the airport input's
highlighted option, and the whole of `FlightChecks`, whose `flight-checks-render.spec.ts` computes the checks' 7:1 against the page in
both schemes from the palette. Other scoped colours are not checked yet. A new text colour or
background MUST be added to `TEXT_PAIRS`. The spec first shows that its formula finds a known pair
below AAA, and that its finder finds each kind of literal. It also fails if any source file under
`src/` other than a spec and the root layout imports `global.css`, by any path, in a JavaScript
`import`, a dynamic `import()` or a CSS `@import`, quoted or not, in `url()` or not, and with or
without a suffix such as `?url` or `?inline`, and if any source file other than a spec imports
`src/lib/styles/palette-support.ts`, which holds the specs' contrast formula and palette reader.

**Inter** is self-hosted from one file,
`src/lib/styles/fonts/inter-latin-wght-normal.woff2`: the variable Latin subset, weights 100 to
900, from the npm package `@fontsource-variable/inter` 5.3.2, under the SIL Open Font License 1.1,
whose text is [`src/lib/styles/fonts/OFL.txt`](src/lib/styles/fonts/OFL.txt) beside it. The
stylesheet's `@font-face` loads it with `font-display: block`, and Vite bundles it as
`/_app/immutable/assets/inter-latin-wght-normal.<hash>.woff2`, so a changed file gets a new name.
A font service MUST NOT be used, because it would tell a third party of every visit. The font is
served before the Worker's token check, as every built asset is, which is allowed because it carries
no personal data. To update it, run `npm pack @fontsource-variable/inter` in a scratch folder, and
copy `package/files/inter-latin-wght-normal.woff2` and `package/LICENSE`, as `OFL.txt`, over the two
files.

### Page-load speed

RFC 2119 keywords; the capitals are load-bearing.

v1.02 SHOULD take every measure that speeds up page load and that a measurement shows helps, and
MUST NOT keep one that a measurement does not (card #120, from Terry's "do as many tricks as possible
to speed page load"). A change meant to speed up a page SHOULD be measured before and after with
[`scripts/measure-page-load.js`](scripts/measure-page-load.js), and its effect recorded here.

**The measurement.** `node scripts/measure-page-load.js`, after `npm run build`,
`npm run db:migrate:local` and `npm run e2e:seed`, times `/pace` and `/flights` from the start of
navigation to the html element losing `mdt-loading`, in WebKit at the phone guard's iPhone size,
cold (an empty cache) and warm (after one visit to the same page). It runs the built Worker under
`vite preview`, as `npm run preview` does, in workerd with its Access check on: the script gives that
Worker a fictional team domain and AUD tags, answers its fetch of the signing keys with a key made
for the run, and sends a token signed with it, so nothing in the build changes. In front of it is a
stand-in for Cloudflare's edge, on a free port, that speaks HTTP/2 over TLS, compresses text as
Cloudflare does and throttles to Lighthouse's mobile settings: a 150 ms round trip, 1,638.4 kbit/s
down and 675 kbit/s up, two round trips more for each new connection's handshakes, and one downlink
that every answer shares. It cannot slow the processor. A run fails when the page was shown without
its footer, its main content or Inter, which would mean the 3-second fallback showed it, and when the
browser used anything but HTTP/2. It prints, for each case, the median, the quartiles and the
extremes, the requests that reached the edge and their bytes, and when the font and the two API
reads started. CI does not run it, because its times depend on the machine.

**What it found** (2026-12-14, on the agentspace host, on `main` at bdfef8b with this change;
5c752f8, which followed, changed only the form, import and export pages). Since S05 the root error
page has scoped styles, so SvelteKit's record of it lists a stylesheet as well as its module. The
build was made once, and its shell was edited into four variants: no preloads, the error page's
module alone, its stylesheet alone, and both. The variants were measured in turns, 3 visits a case
a turn, for 15 visits a case, so that the host's load fell on all of them alike. A difference
counts only when it is larger than the spread between the quartiles.

| Case | No preloads | Module alone | Stylesheet alone | Both |
|---|---|---|---|---|
| `/pace` cold | 1,374 ms (1,372–1,403) | 0 ms | +4 ms | −157 ms |
| `/flights` cold | 1,373 ms (1,373–1,379) | +1 ms | +2 ms | −46 ms |
| `/pace` warm | 386 ms (385–387) | 0 ms | +1 ms | −2 ms |
| `/flights` warm | 386 ms (385–388) | +1 ms | 0 ms | −2 ms |

The first column is the median, with the quartiles; the others are the median of each turn's
difference from it. With both preloaded, `/pace` cold took 1,221 ms (1,215–1,343) and `/flights`
cold 1,328 ms (1,325–1,334), and each of the 5 turns saved between 94 and 160 ms on `/pace` and
between 42 and 53 ms on `/flights`. A cold visit made 29 requests to `/pace` and 32 to `/flights`,
about 111 KB on the wire, of which Inter is 48 KB. A warm visit made 3: the shell, which the
browser revalidates, and the two API reads.

- **Kept: a `modulepreload` of the root error page's module and a `preload` as a style of its
  stylesheet** (`scripts/shell-preloads.ts`). SvelteKit's shell already preloads the entry, the
  root layout, the page and their stylesheets, but its client loads the root error page, `nodes[1]`,
  beside the root layout before it runs any load, and waits for both the module and its stylesheet,
  which it only discovers once it is running. So both API reads waited for them on every cold visit.
  With one of the two preloaded the reads still waited for the other, which is why each alone saved
  nothing. The files' names carry the build's hash, so `src/app.html` holds a marker after the
  scheme script, and the build replaces it in the built Worker's shell with the links. The
  stylesheet is preloaded, not linked as a stylesheet, which would change the cascade. The build
  fails when it cannot: when the marker is missing or appears more than once, when it sits inside
  an HTML comment or a `<script>`, `<style>`, `<template>`, `<noscript>`, `<title>` or `<textarea>`
  element left open before it, when SvelteKit's record of the error node does not start with node
  1's own module or lists anything but built stylesheets, when a file was not built, or when
  SvelteKit's `paths.base` or `paths.assets` is set, because the links' hrefs are from the site
  root. A record that lists no stylesheet preloads the module alone. CI's
  `node scripts/check-built-shell-preload.js` then asks the built Worker for every page's shell, a
  year's, an unknown route's, the old address of a year's and a missing flight's, and requires each link once in each, outside those
  regions, and an answer of the right type from each href. It also requires the preloaded stylesheets to
  be exactly the ones that the client entry every shell loads brings in with the error page's
  module, so that neither a preload the page would not use nor a stylesheet left without its
  preload can ship.
- **Dropped: the module's preload alone, and the stylesheet's alone.** Each saved nothing measurable
  above, so neither is kept without the other. Before S05 gave the error page a stylesheet, the
  module's preload alone saved a median of 162 ms a turn on `/pace` cold and 51 ms on `/flights`
  cold, on `main` at 0382f8a.
- **Dropped: a preload of the Inter file.** Measured on `main` at 0382f8a, before S05, it started
  the font at the same time as the app's code, and the 48 KB then took the downlink from the code
  that every read waits for, so the page came later: +83 ms a turn on `/pace` cold and +72 ms on
  `/flights` cold. With the error page's module preloaded as well, it made `/pace` cold 47 ms slower
  than the module's preload alone, more than the spread, and `/flights` cold 26 ms faster. PR #91's
  review measured the font's preload on top of the module's separately and found `/pace` cold 88 to
  95 ms slower. A measure that slows a page by more than the spread is not one that a measurement
  shows helps, so it was dropped. The browser asks for Inter by itself once the stylesheet has
  arrived, while the code is still running.
- **Dropped: starting the API reads from the shell.** WebKit reuses a
  `<link rel="preload" as="fetch">` for a later `fetch` only through its HTTP cache, and every API
  answer is `Cache-Control: no-store`, which MUST stay: a WebKit check on 2026-12-14 found two
  requests for each read whenever the answer was `no-store`, with or without the load's own
  `accept` header and `redirect: 'manual'`, and one only when the answer could be cached. SvelteKit's
  `load` takes a response started elsewhere only from the `data-sveltekit-fetched` script elements
  that server-side rendering writes, which is a private format, so feeding it from an inline script
  would be a second cache and was not built.
- **Already in place: long-lived caching.** `@sveltejs/adapter-cloudflare` writes a `_headers` file
  into the Worker's static assets that sends `Cache-Control: public, immutable, max-age=31536000` for
  every file under `/_app/immutable/`, Inter included, and `no-cache` for the rest of `/_app/`, and
  `npm run preview` sends the same. Nothing was added.
- **Already in place: fewer round trips for the code.** The shell already preloads every module of
  the page it serves. Bundling the whole app into one file (`bundleStrategy: 'single'`) would put the
  airport table, which the flight list MUST NOT load (`src/lib/airport-table-loading.spec.ts`), into
  every page's one file, and was not tried.

## License

MIT. See [LICENSE](LICENSE). The Inter typeface in `src/lib/styles/fonts/` is under the SIL Open
Font License 1.1; see [its licence](src/lib/styles/fonts/OFL.txt).
