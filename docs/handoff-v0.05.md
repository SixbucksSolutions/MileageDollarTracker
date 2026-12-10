# Architect handoff: v0.03 done, v0.05 next

Written by the architect on 2026-12-10 at the close of v0.03, for the architect session that works
v0.05. It was written for v0.04 and renamed from `handoff-v0.04.md` when v0.04 moved after v1.0.
[AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file holds
the state and the working knowledge that neither records. [handoff-v0.03.md](handoff-v0.03.md)
and [handoff-v0.02.md](handoff-v0.02.md) still hold earlier working knowledge, and SHOULD be read
with this one.

RFC 2119 keywords; the capitals are load-bearing.

## v0.05 laid out, 2026-12-10

Terry said go on v0.05 on 2026-12-10. Epic card #6 records what was decided at layout, and stories
#50 to #58 hold the work. This section supersedes the rest of the file wherever they differ.

- **The turns:** T01 #50 (PQP activity table) and #51 (thresholds config and standing); T02 #52
  (new API date with PQP activity) and #53 (2026's and 2027's thresholds from United's page); T03
  #54 (activity pages), #55 (import saves activity and partner flights) and #56 (years API); T04
  #57 (years page); T05 #58, Terry's check, which is the epic's last story.
- **Thresholds live in `src/lib/qualification-years.json`**, Silver and Gold only, each year with
  United's source URL (Terry, 2026-12-10: a config file "easy to update later", and later the same
  day "database is actually fine if you prefer, I just didn't want them hard coded"; the architect
  kept the file, because it needs no migration, page or API and the values are public).
- **Counts from Terry's activity file, taken on the host on 2026-12-10:** every year from 2021 to
  2026 has non-flight PQP rows, and the file has **no partner flights**. An earlier count that
  reported a few in 2021 and 2022 was wrong: the architect's script read `UNITED_EXPRESS_CARRIERS`
  as a list of codes, when it is a list of objects, so it counted United Express flights, which the
  import already saves as `UA`, as partner flights (found by #55's review). A first import under #55
  saves 69 flights and 32 activity rows. No value from the file was recorded.
- **Files owned per turn, so stories in a turn never touch the same file:** in T03, #54 owns
  `src/routes/+layout.svelte` and #55 owns the import preview, client, page and endpoint.
- **One dev lead for the epic, at Opus/high**, started by the architect on 2026-12-10.
- **Card #21 joined the epic on 2026-12-10** (Terry: "cool I love your plan"): the Cloudflare
  secrets move into a GitHub Environment, `production`, that only `main` can use. The order MUST be
  #59 (Terry creates the environment and adds the secrets, keeping the repository copies), then #21
  (the workflows name the environment), then #60 (Terry deletes the repository copies and dispatches
  a Deploy). A job that names a missing environment creates it empty, so #21 MUST NOT merge before
  #59 is done. #60 blocks #58.
- **Booked flights are ordinary flights dated after today.** Terry entered his booked 2027 flights
  that way on 2026-12-10, and counts them as certain ("booked flights are 98% likely to happen so I
  price them in and don't separate personally"). On the architect's advice, #56 and #57 tell
  them apart: each tier's headline standing counts flown and booked flights together, and a
  secondary standing counts flown flights alone. A booked flight's PQP is United's own figure,
  shown at booking, not an estimate (Terry, 2026-12-10). Card #8, v0.07, records that its import
  SHOULD still compare a flight's posted PQP and PQF with the saved ones, because United says they
  can differ.
- **Award flights count toward the four United-operated flights** when they earn PQP (Terry,
  2026-12-10: "Keep the rule and also default the "is PQF" check to on. I take WAY more paid flights
  than award flights"), although United's terms say four paid segments and qualify.html gives award
  flights PQP. #61 makes the add-flight form start with PQF ticked.
- **"Today", which splits flown from booked, is the UTC date on the Worker** (architect, 2026-12-10).
  No zone is committed, because one would point at where Terry lives and he travels. It is wrong
  only on the evening before a flight, and only for the flown/booked split; v0.06 MAY take a zone
  from a deploy-time variable or the browser's date.
- **www.united.com does not answer from the agentspace host** (found by #53 on 2026-12-10; every
  URL timed out, robots.txt included, which looks like a block on cloud addresses). United's pages
  SHOULD be read from a Wayback Machine snapshot, with the snapshot URL and capture date recorded,
  or fetched from the laptop through the keeper. Search-engine summaries MUST NOT stand in for them.
- **A ticket's airfare is split across its flights by the PQP United posted for each** (Terry,
  2026-12-10), as the README's "Data per flight" says. Price stays optional until the flight ratios
  after v1.0.

## v0.04 moved after v1.0, 2026-12-10

Terry said go on v0.04 on 2026-12-10, and the first question put to him was whether flown miles are
needed before v1.0. He moved them after v1.0, on the architect's recommendation: 2027's Silver and
Gold are earned on PQP and United-operated flights, and flown miles feed only dollars per mile, a
flight ratio that is already after v1.0. This section supersedes the rest of the file wherever they
differ.

- **No v0.04 stories were laid out and no dev lead was started.** Epic card #5 is archived with a
  comment saying so, as #2 was. The version number v0.04 is not reused, and v0.05 to v1.0 keep
  their numbers and cards.
- **The README records the move** in the milestone table, the "Data per flight" table and the After
  v1.0 section, which now lists Flown miles beside Flight ratios.
- **Flown miles stay as they are:** the nullable `flown_miles` column and the form's optional
  Flown miles field, typed by hand. The import leaves them blank. Nothing before v1.0 SHOULD change
  them.
- **v0.05, Qualification years, epic card #6, is next.** Its stories MUST NOT be laid out until
  Terry says so for v0.05. Before laying it out, the architect SHOULD compare card #6 with the
  README's milestone row, and SHOULD decide with Terry how the non-flight activity that earns PQP,
  which the import reports and does not save, is stored and counted.
- **The "Starting v0.04" questions below are OBE**, overtaken by the move, except the migration that
  drops the `operating_carrier`, `marketing_carrier` and `currency` columns, which MAY ride along
  with any later epic's migration.

## Where things stand

- **v0.03, History import, is done and closed.** Terry imported his real history on the deployed
  app on 2026-12-10, a second import of the same file saved nothing, and he moved epic #4 and
  stories #41 to #49 to Completed the same day. The dev lead's epic report is a comment on #4.
- **`main` was at the commit that added this file**, with no open PRs, at schema version 5 and API
  date `2026-12-10`, when v0.03 closed. v0.05 has since moved them: schema version 6 (#50) and API
  date `2026-12-11` (#52), with `2026-12-09` and `2026-12-10` retired.
- **The v0.03 dev lead is archived**, and its worktree removed. The host has only `main` checked
  out, and its disk was 42% full on 2026-12-10.
- **v0.04, Flown miles, is epic card #5**, in Backlog. Terry asked on 2026-12-10 to work it. Its
  card was brought in line with the README's milestone row on 2026-12-10: flown miles only.
- **Card #21** (Cloudflare secrets in a GitHub Environment) is still in Backlog outside any epic.
- **Card #40** and the README's "After v1.0" table hold every idea Terry has moved past v1.0,
  including the flight ratios that left v0.04.

## What v0.03 built

| Piece | Where |
|---|---|
| Flights table rebuilt: UUID primary key; cabin, fare class and price nullable; carrier and currency columns kept, nullable with defaults | `migrations/0005_flights_rebuild.sql` |
| Airport table: 4,134 airports worldwide with an IATA code and scheduled service, with latitude and longitude to 4 places, and a size used by search | `src/lib/airports-data.ts`, built by `scripts/build-airports.js` and `scripts/airports-build.js`; looked up by `src/lib/airports.ts` |
| The table in its own client chunk, about 119 KB gzipped, loaded by the add, edit and import pages and not by `/flights` | `vite.config.ts`, `src/lib/flight-format.ts`, enforced by `src/lib/airport-table-loading.spec.ts` |
| Airport autocomplete, an ARIA combobox | `src/lib/components/AirportInput.svelte`, `src/lib/airport-combobox.ts` |
| API `2026-12-10`: nullable cabin, fare class and price; every airport checked against the table; bulk import, all or nothing, 409 on duplicates | `src/routes/api/2026-12-10/`, renamed `2026-12-11/` by #52; `src/lib/flight-import.ts` |
| United activity CSV parser, pure, for the browser | `src/lib/activity-csv.ts`; `scripts/activity-counts.js` prints counts only |
| Import page with a preview of new flights, duplicates, bad rows and non-flight PQP rows | `src/routes/flights/import/`, `src/lib/import-preview.ts`, `src/lib/import-client.ts` |
| United Express operating carriers read as `UA` | `src/lib/united-express.ts` |

## Decisions Terry made during v0.03 that bind v0.05

All on 2026-12-09 unless dated otherwise.

- **The airport table is worldwide**, so that no committed list points at the airports he has flown
  through. Its coordinates are what flown miles will be worked out from, after v1.0.
- **Cabin is never inferred from fare class**, because there are almost always exceptions.
- **United Express carriers `OO`, `YV`, `YX`, `C5`, `G7` and `ZW` are read as `UA`**, with the
  flight number kept as the file gives it.
- **No DOM test library for now.** Adding jsdom was refused in auto mode, and Terry said not for
  now. Component behaviour is tested through pure modules such as `airport-combobox.ts`.
- **Non-flight activity that earns PQP is reported by the import and not saved.** How it is stored
  is decided with v0.05 (#6), where it counts toward a year's PQP.
- **v1.0 is the minimum that works with his real data**, and flight ratios wait until after it.

## How v0.03 was run, which worked

- **One dev lead for the epic at Opus/high**, each story through a subagent in its own worktree,
  an Opus/high review of every PR, and a second review whenever the fixes added logic. Peak
  subagents at once: T01 3, T02 2, T03 1, T04 1.
- **Stories started as soon as their own entry requirements were met**, so turns overlapped.
- **A story that needed Terry's real file ran over it on the host, counts only**, before its PR was
  merged. No real value went into a PR, card or message.
- **Terry added a story mid-epic (#49) when a privacy problem appeared**, rather than committing his
  airport codes in an extras file.

## Working knowledge for the next architect

Everything under this heading in the earlier handoffs still holds. These are new:

- **Fictional flights MUST use airports that are in the table**, because the form and the API now
  refuse any other code. Use real large airports on dates far in the future, such as `SFO` to `ORD`
  on `2099-01-01`. A code that MUST NOT resolve, such as in an example `Description`, SHOULD be
  `ZZZ` or `QQQ`, which no airport has; `AAA`, `BBB`, `CCC` and `YYY` are real airports. Foreign
  airports in tests SHOULD be `NRT`, `CDG`, `SYD`, `GRU` or `JNB`, which are not in Terry's history.
- **`/flights` MUST NOT load the airport table.** Anything the list shows that needs it, flown miles
  included, SHOULD be worked out on the server or stored, not computed in the list page's browser
  code. `airport-table-loading.spec.ts` fails if the table reaches the list.
- **A dev lead's brief MUST name the epic's last story, Terry's demo included.** The v0.03 dev lead
  moved epic #4 to Ready For Review while #48 was still in Needs Terry, because its brief named the
  last story it held.
- **A brief SHOULD name the `Co-Authored-By` trailer for each model.** Sonnet subagents signed
  commits as Opus because the shared brief said to, and the squash message corrected it.
- **Remove a merged story's worktree promptly.** Each worktree with `node_modules` is about 470 MB,
  and the root disk filled once in v0.03 and broke an `npm ci`.
- **A CI or deploy watch SHOULD tolerate a `gh` API 502** and keep watching.
- **Board lanes, by id**, for `localswim card move`: Backlog `ca0f8c39-c82f-407f-8a4e-bc83c7c7e4f7`,
  Ready For Work `d6101f7d-9278-41c5-9dd2-365d48e45b3d`, In Progress
  `d59cda59-8268-4d5d-b621-3934588b9e61`, Blocked `57d04af9-c3a7-4553-a6fb-30cb4d23064c`, Needs Terry
  `99593bff-d939-4fda-9121-0232c4c19959`, Ready For Review `a8575122-5fa6-4dc4-b6e5-1da00fcd33e4`.
  A card's description is replaced with `localswim card description <board> <ticket> <file>`.
- **The keeper releases the host and leases at a stopping point and brings them back to resume.**
  Before a stop, record where things stand in the current handoff and the README, committed and
  pushed, then ask the keeper by cross-session message, quoting Terry.
- **`data/united-activity.csv` on the host is Terry's real activity CSV**, and
  `data/booked-2027.csv` his booked 2027 trips for v0.07. Both are gitignored.

## Starting v0.04, OBE

When Terry says to lay it out, these are the questions the first turn SHOULD settle with him:

- **Whether flown miles are needed for v1.0 at all.** Silver is reached on PQP and PQF, and the only
  use the README gives flown miles is the dollars-per-mile ratio, which moved after v1.0. AGENTS.md
  says a feature not needed to enter, keep and check his flights and pace SHOULD be proposed for
  after v1.0. The architect SHOULD put this to him first; if he moves it, v0.04 is skipped and v0.05
  is next.
- **What "flown miles" means:** the great-circle distance between the two airports' coordinates in
  statute miles, rounded to a whole mile, is the usual measure and the likely answer. United's own
  segment miles can differ by a few miles, and the activity CSV's `Miles` column is award miles, not
  distance.
- **Stored or worked out on read.** The `flown_miles` column and the form's Flown miles field already
  exist, nullable. Working it out on read needs no migration and is always current; storing it lets
  Terry override a value but needs a backfill of the imported flights. Either way the list MUST NOT
  load the airport table in the browser.
- **Whether a typed value still wins**, and whether the form's field stays, goes read-only or goes.
  Removing a field from the API's body or making it read-only changes the `2026-12-10` contract, so
  the layout MUST say whether that needs a new date. Filling a value that was null does not.
- **Clean-ups that could ride along:** the migration that drops the `operating_carrier`,
  `marketing_carrier` and `currency` columns kept by 0005 for the deploy window. It is not needed for
  v1.0 and MAY wait.
