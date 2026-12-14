# Architect handoff: v1.1 done, v1.2 next

Written by the architect on 2026-12-14, after Terry approved v1.1, for the architect session that
works v1.2. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this
file holds the state and the working knowledge that neither records. The earlier handoffs,
[handoff-v1.1.md](handoff-v1.1.md), [handoff-v1.0.md](handoff-v1.0.md),
[handoff-v0.08.md](handoff-v0.08.md), [handoff-v0.06.md](handoff-v0.06.md),
[handoff-v0.05.md](handoff-v0.05.md), [handoff-v0.03.md](handoff-v0.03.md) and
[handoff-v0.02.md](handoff-v0.02.md), still hold working knowledge and SHOULD be read with this one.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **v0.01 to v1.1 are approved.** Terry moved v1.1, epic #83 with #96 to #107, to Completed on
  2026-12-14, after his demo (#106) passed all five steps. Card #83 holds the dev lead's epic report.
- **Every page is drawn in the browser from the JSON API** (v1.1). Server-side rendering is off,
  nothing is prerendered, and no `+page.server.ts` or `+layout.server.ts` exists. A page's URL
  answers with the app shell alone, which carries no personal data, and every page and API route
  still checks the Access token.
- **The API's served date is `2026-12-14`**, and `2026-12-12` is retired. It added `GET .../status`
  for the footer, made each list's order part of the contract, and took an optional
  `Idempotency-Key` on the flight and PQP activity `POST`, kept 24 hours in the D1 table
  `idempotency_keys`. The database's schema version is 7.
- **CI guards the single-page app:** `scripts/check-shell.js` fetches every page's raw HTML against
  the fictional seed and fails on any seed-only value in it, `src/routes/no-server-load.spec.ts`
  fails on any server load, and the phone guard requires `/pace` to show a seeded value so that the
  shell check cannot go blind there.
- **swimcoach shows no MDT milestone.** `scripts/milestones.json` lists none, and the keeper stopped
  `v1.1` and `v1.1-T04`. The keeper does not keep the reporter running on an empty list, so the
  architect MUST tell the keeper to start it when v1.2's first milestone is added.
- **The v1.1 dev lead's session is archived** once its epic report is on #83, as AGENTS.md says. Its
  title had become "MDT v1.1 T03 dev lead (EC2)" during T03; it did not rename itself, Terry did not
  say whether he had, and the cause is not known.
- **The open epics are v1.2 to v1.6, cards #84 to #88**: v1.2 Pace insight (#84, with #40), v1.3
  Confidence and what-ifs (#85), v1.4 Flight costs (#86), v1.5 Phone layout and visual design (#87)
  and v1.6 Upkeep in 2027 (#88, with #81). None has its stories laid out.
- **One looks item has no card:** the app serves no `favicon.ico`, so a browser's console shows a
  404 for it (Terry's demo, 2026-12-14). It is visual design, so it waits for v1.5 (#87), and the
  architect SHOULD offer Terry a card for it there.
- **The epic report on #83 lists five follow-ups**, the favicon among them. The one with no epic yet
  is CI's dev-server steps printing wrangler's "Missing required secrets: ACCESS_EXPORT_CLIENT_ID"
  warning, which is harmless, because CI rightly has no such secret, but is noise in a public log;
  the architect SHOULD offer Terry a card for it under v1.6 (#88).

## Starting v1.2

Card #84, card #40 and the README's v1.2 row are the plan: the burndown rate and the pace graph,
the recovery estimate and the recovery by cabin. The demo is Terry seeing his burndown rate and the
graph on his phone, and on a computer what it would take to get back on target, in trips by cabin.
Its stories MUST NOT be laid out until Terry says so. These are the questions the first turn SHOULD
settle with him, one at a time:

- **What the burndown rate measures.** Card #40 has 1.0 as the ideal straight line that reaches the
  target on December 31. Which target (each tier, or the next one not met), whether booked flights
  count, and what a year shows once its target is met are his to say.
- **How the graph is drawn.** Hand-drawn SVG in Svelte or a chart library, which would be a new
  dependency. The graph is function, not looks (AGENTS.md, The board), but its typefaces and
  colours wait for v1.5. On a phone it replaces the table; a computer shows the table, the rate and
  the graph.
- **What "his own history" means** for the recovery estimate and the recovery by cabin: which
  years or which window, and what a cabin with no past flights shows. The cabins are economy,
  Premium Plus, First and Polaris (card #84); the saved flights' cabin field MAY be empty.
- **Whether the API keeps its date.** New fields on the years report, or a new read, are the
  architect's to weigh against the API's date rules (README, Stack, the API row): a new method or a
  breaking change gets a new date, and a new optional field keeps it. A new date retires
  `2026-12-14` and moves every page with it.
- **Every figure MUST come from the API's `asOf` and saved data**, as the pace does today, and MUST
  NOT read the browser's clock.

## Working knowledge for the next architect

Everything under this heading in the earlier handoffs still holds. These are new from v1.1:

- **A new page MUST be added to `PATHS` in `scripts/check-shell.js` and to
  `scripts/check-pages-405.js`**, and a page that shows a value derived from the seed SHOULD add
  that value to `SEED_ONLY` in `scripts/shell-verdict.js`, so that the shell check can see a leak on
  it. A check that finds nothing MUST first be shown to find something: #105's first review found
  the check blind on `/pace`, because no seed value appeared there.
- **A page's load is a universal `+page.ts` that reads through `readJson`** in `src/lib/api-client.ts`
  with the `fetch` SvelteKit gives it, and MUST NOT catch what it throws. Each page's reads live in
  a `src/lib/*-reads.ts` module that checks the JSON's shape and MUST NOT import `src/lib/server/`.
- **A story added after its turn has closed takes the open turn's number and the next story
  number**, as #107 became E1.1-T03-S12 when Terry added it after T02 had closed.
- **Deploy keeps only the newest queued run.** A merge's Deploy that is still queued when the next
  push lands is cancelled, and the later run carries both merges; a run that has started is never
  cancelled. The dev lead records the run that carried the story.
- **Reviews that break the code on purpose earned their keep.** v1.1's reviewers mutated the reads,
  the shell check and the restore drill, and found the shell check blind on `/pace`, a flight-number
  pattern that missed `"flightNumber":9995,`, and two mutations of the restore drill that its spec
  had always missed. A dev lead SHOULD keep asking its reviewers to do this.
- **CI's slow runner can be reproduced on the host** with `taskset -c 0` and nine busy loops, about
  10 times slower, which reproduced PR #74's 14 timeouts in `scripts/restore-drill.spec.ts` (#107).
  A margin SHOULD be measured there, not only under a lighter load.
- **Before merging, the architect compares a PR's diff with the one it read**, file by file, so a
  merge of main or a nit commit is seen for what it is, and merges with `--match-head-commit` at the
  reviewed head.
- **A demo waiting on Terry moves to Needs Terry**, which pauses its turn's clock and raises GO TO
  KEYBOARD on his phone; it moves back to In Progress when he starts the steps. Terry accepted that
  for #106. A card left in Needs Terry that does not need him, as #104 was, raises it falsely.
- **The laptop's time zone was Eastern on 2026-12-14.** Times shown to Terry are read from the
  system each time, never assumed.

## Prompt for the next architect session

Terry MAY paste this into a fresh or cleared architect session on the host:

> You are "MDT Architect (EC2)" on the Mileage Dollar Tracker agentspace host, in
> `~/MileageDollarTracker`. Pull main, then read AGENTS.md, README.md and docs/handoff-v1.2.md in
> full, then the working-knowledge sections of docs/handoff-v1.1.md, docs/handoff-v1.0.md and
> docs/handoff-v0.08.md. Load the board credentials and read epic card #84 (v1.2 Pace insight) and
> card #40 under it. I'm saying go on v1.2: settle the first-turn questions in the handoff with me
> one at a time, then lay out v1.2's stories on the board, add the `v1.2` milestone and tell the
> keeper to start the reporter, and start one Opus/high dev lead titled "MDT v1.2 dev lead (EC2)".
> Walk any step of mine one per turn.
