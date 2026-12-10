# Architect handoff: v0.02 done, v0.03 next

Written by the architect on 2026-12-09 at the close of v0.02, for the architect session that works
v0.03. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file
holds the state and the working knowledge that neither records. [handoff-v0.02.md](handoff-v0.02.md)
still holds the identifiers, the CSV's header and the data sources, and SHOULD be read with this one.

RFC 2119 keywords; the capitals are load-bearing.

## Resumed, 2026-12-10

- **#48 is done.** Terry imported his real activity CSV on the deployed app, and a second import of
  the same file showed every flight as a duplicate and saved nothing. #48 and epic #4 are in Ready
  For Review, and v0.03 waits only on Terry's approval of the epic.

## Stopping point, 2026-12-09 evening

Terry stopped for the day after v0.03's last code story deployed. This section supersedes "Where
things stand" below wherever they differ.

- **`main` is at 5eee592**, with no open PRs, and is deployed. Schema version 5.
- **v0.03, epic #4, is In Progress.** Stories #41 to #47 and #49 are merged, deployed and in Ready
  For Review, each with a comment saying what was checked. The dev lead's epic report is a comment
  on #4.
- **#48, Terry's import of his real activity CSV, is in Needs Terry** and is the only work left in
  the epic. Its steps are on the card. His flight list is empty, so the import starts clean. When he
  has saved and re-imported, the architect moves #48 and #4 to Ready For Review, and Terry approves
  the epic.
- **The architect and the v0.03 dev lead sessions are kept, not archived** (Terry, 2026-12-09), so
  work resumes in them. The dev lead has nothing left to do; it is archived only on Terry's yes.
- **The agentspace host and every lease are released** (Terry, 2026-12-09), through the keeper.
  Resuming starts with the keeper bringing the host back.
- **The old v0.01 and v0.02 worktrees were removed** on Terry's yes, with their branches kept, which
  took the host's disk from 85% to 43% full.

## Where things stand

- **v0.02, Flights, is done and closed.** Terry checked every story on the deployed app and moved
  epic #3 and stories #22 to #39 to Completed on 2026-12-09. Its dev lead is archived.
- **`main` is at 1bfdee1** when this was written, with no open PRs. Schema version 4.
- **v0.03, History import, is epic card #4**, in Backlog. Its stories are not laid out and MUST NOT
  be until Terry says so. Its card and the README's milestone table hold the plan, and both now
  start with the airport table.
- **Card #21** (Cloudflare secrets in a GitHub Environment) is still in Backlog outside any epic.
- **Card #40** and the README's "After v1.0" table hold every idea Terry has moved past v1.0.
  Nothing on them is to be built before v1.0 unless Terry says so.

## What v0.02 built

| Piece | Where |
|---|---|
| Flight table, keyed for now on integer `id` with a unique UUIDv4 `uuid` filled by a trigger | `migrations/0002` to `0004`, `src/lib/server/flights.ts`, `src/lib/server/flight-id.ts` |
| One set of rules for a flight, shared by the form and the API | `src/lib/flight-rules.ts`, `src/lib/flight-form.ts`, `src/lib/flight-json.ts` |
| JSON API, version `2026-12-09`, with problem JSON, 413 over 64 KiB, 415, 405 with `Allow`, no CORS | `src/lib/api.ts`, `src/lib/server/api-response.ts`, `src/routes/api/` |
| Pages that write only through the API with `fetch`; no form actions, and CI checks a page `POST` gets 405 | `src/lib/flight-client.ts`, `src/routes/flights/`, `scripts/check-pages-405.js` |
| Character filters on every field, by typing, paste, drop and IME | `src/lib/field-characters.ts`, `src/lib/actions/allow-characters.ts` |
| Delete only from the list, through a native `<dialog>` | `src/lib/components/DeleteFlightDialog.svelte` and its neighbours |
| ES2025 build target, a notice for older browsers, and a CI check for down-levelled syntax | `vite.config.ts`, `src/app.html`, `scripts/check-es2025-build.js` |
| `/` answers 307 to `/flights`; the schema version is in every page's footer | `src/routes/+server.ts`, `src/routes/+layout.*` |
| Airline `UA` and currency `USD` as deployment constants | `src/lib/deployment.ts` |

## Decisions Terry made during v0.02 that bind v0.03

- **JavaScript is required through v1.0**, and the browser baseline is ES2025: current desktop
  Chrome, and Chrome on iOS 27.2 (WebKit). Terry's phone is an iPhone 16 Pro, 402 by 874 CSS
  pixels at a device pixel ratio of 3.
- **Every write goes through the API.** A new method or a breaking change MUST get a new API date;
  a backwards-compatible change, such as a new optional field, keeps `2026-12-09`. **A bulk import
  endpoint would be a new method, so it needs a new date.** The import MAY instead send one `POST`
  per flight to the existing endpoint; v0.03's layout MUST choose and say why.
- **The UUID SHOULD become the primary key** in v0.03's table rebuild, which MUST NOT recreate the
  `flights_fill_uuid` trigger, because it keys on the integer `id`.
- **The airport table comes first in v0.03** (Terry, 2026-12-09): OurAirports' public-domain data,
  committed to the repo, which the form autocompletes from and the server and API check every code
  against. Terry is fine shipping a new version when the list changes. It is not personal data, so
  it MAY be a static asset. v0.04's flown miles are worked out from it.
- **The table rebuild MUST make cabin, fare class and price optional**, as epic #4's card says,
  because the CSV has none of them and Terry has prices for only some flights.
- **v1.0 is the minimum that works with Terry's real data** (AGENTS.md). Function and risk are
  pulled early, looks pushed late, and visual design waits until after v1.0.
- **v0.06's pace is a straight line, as of the later of today and the latest entered flight.** A
  booked flight later than today moves that date forward with its PQP, so a quiet stretch before a
  booked flight does not count against him. The README's milestone table has the exact wording.
- **The redirect from `/` is temporary**, a 307, because the pace may become the landing page.

## How v0.02 was run, which worked

- **One dev lead for the whole epic**, at Opus/high, running each story through a subagent in its
  own worktree, with an Opus/high review of every PR, and a second review when the fixes added
  logic. Peak concurrent subagents per turn: T01 2, T02 2, T03 1, T04 1, T05 1, T06 1, T07 2, T08 3,
  T09 4, T10 1.
- **Terry added stories during the demos.** v0.02 grew from 6 stories to 18, each a new card in
  the first turn its entry requirements allowed, planned against which files each story touches so
  that stories in one turn never touch the same file.
- **The architect reviewed every PR's source diff before merging**, merged at the reviewed head,
  watched the deploy in the background and recorded what was checked on the card.
- **Terry checked each deployed change himself, one step per turn**, on his PC or his iPhone, with
  fictional data. Each step said exactly what to click and what he should see.

## Working knowledge for the next architect

Everything under this heading in handoff-v0.02.md still holds. These are new:

- **Merge from the scratchpad:** `gh pr merge <n> --repo SixbucksSolutions/MileageDollarTracker
  --squash --delete-branch --match-head-commit <sha>`.
- **Watch a deploy in the background:** find the `deploy.yml` run by the merge commit's sha, then
  `gh run watch <id> --exit-status`, then print the time with `date '+%-I:%M%P %Z'`. A push queued
  behind another cancels the older queued deploy.
- **A request with no token never reaches the Worker:** Access answers it first with a 302 to its
  login page. The Worker's own 403 is what CI's smoke test checks. A card's "Done when" MUST NOT ask
  for a 403 from the deployed app.
- **The browser's own validation runs before the app's.** A required or patterned field is refused
  by Chrome before any request is sent, so a demo of the app's field errors MUST use a rule only the
  app checks, such as a destination equal to the origin.
- **Read Terry's screenshots closely before calling a bug.** In the edit demo a value landed in the
  field below the intended one; asking him to open the edit page showed it was the field he typed
  in, not a bug.
- **An exhaustive spec can time out under CI's load.** `field-characters.spec.ts` once did. A loop
  of thousands of cases SHOULD collect failures and assert once, not raise the timeout.
- **`start_session` is refused on a turn that a peer's message or a background event started.**
  Start the v0.03 dev lead on a turn Terry's own message started.
- **`archive_session` is refused once by a hook**, which returns the input to send again. Send it
  once more exactly as given, and only after Terry has said yes.
- **A board card's text can drift from the README.** Before laying out an epic, compare the epic's
  card with the README's milestone row; epic #4's card was brought in line on 2026-12-09.
- **Real data on this host lives only in `data/`**, which is gitignored. `data/booked-2027.csv`
  holds Terry's booked 2027 trip for v0.07. United's activity CSV is still on the laptop; ask the
  keeper for it when the import story needs it.
- **The flight list's caption scrolls with the table on a phone.** It is cosmetic and waits until
  after v1.0 unless Terry asks.

## Starting v0.03

When Terry says to lay it out, these are the questions the first turn SHOULD settle:

- **Which airports the table holds:** every OurAirports airport with an IATA code, or a filtered
  set, and the size of the asset the form loads.
- **How autocomplete works on an iPhone** with JavaScript required: a `<datalist>` or a small
  custom list, keeping the A to Z filter on the code fields.
- **The rebuild migration:** UUID as the primary key, cabin, fare class and price nullable, and the
  API's contract for a null in each. Making a field nullable in a response is a change to the
  `2026-12-09` contract, so the layout MUST say whether it keeps the date.
- **The import's path:** where the file is parsed, how the preview shows bad rows, non-flight PQP
  rows and duplicates, and whether it writes through the existing `POST` or a new dated endpoint.
- **Test data MUST be fictional**, such as `ZZ 9999 ZZZ - QQQ` rows on dates far in the past or
  future.
