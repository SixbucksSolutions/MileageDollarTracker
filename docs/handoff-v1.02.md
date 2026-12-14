# Architect handoff: v1.1 done, v1.02 next

Written by the architect on 2026-12-14, after Terry approved v1.1, for the architect session that
works v1.02. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this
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
  architect MUST tell the keeper to start it when v1.02's first milestone is added.
- **No dev lead is running.** The v1.1 dev lead's session was archived on 2026-12-14, with Terry's
  OK, after its epic report reached #83. Its title had become "MDT v1.1 T03 dev lead (EC2)" during
  T03; it did not rename itself, and the cause is not known.
- **The open epics are v1.02 to v1.09**, in the order Terry set on 2026-12-14, each blocked by the
  one before it: v1.02 Visual design (#111), v1.03 Burndown rate (#40), v1.04 Pace graph (#108),
  v1.05 Pace insight (#84), v1.06 Confidence and what-ifs (#85), v1.07 Flight costs (#86), v1.08
  Phone layout (#87) and v1.09 Upkeep in 2027 (#88, with #81). That day Terry made the burndown rate
  and the pace graph epics of their own, put the visual design first, and made every version after
  v1.1 two-digit (AGENTS.md, The board). None has its stories laid out.
- **The epic report on #83 lists five follow-ups.** The favicon 404 Terry saw in v1.1's demo is now
  part of v1.02 (#111). CI's dev-server steps print wrangler's "Missing required secrets:
  ACCESS_EXPORT_CLIENT_ID" warning, which is harmless, because CI rightly has no such secret, but is
  noise in a public log; the architect SHOULD offer Terry a card for it under v1.09 (#88).

## Starting v1.02

**What the app looks like today:** the browser's defaults. No page sets a typeface, so text is drawn
in the browser's serif, links are the default blue and purple, and there is no global stylesheet:
`src/routes/+layout.svelte`, the pages and the components in `src/lib/components/` each carry a
small scoped `<style>` for layout only, such as the phone guard's wrapping on `/pace` and `/years`.
`static/` holds only `robots.txt`, so there is no favicon.

Epic card #111 and the README's v1.02 row are the plan: real typefaces, a colour palette and a
considered look for every page, and a favicon. Terry, 2026-12-14: "I'm gonna want real fonts and a
site that doesn't look like MySpace from 1995". The demo is Terry using every page in the design he
chose, on a computer and on his phone. Its stories MUST NOT be laid out until Terry says so. These
are the questions the first turn SHOULD settle with him, one at a time:

- **The direction, chosen by Terry from a few shown to him.** He has "feelings on typefaces"
  (2026-12-09), so the architect SHOULD show two or three directions, each a typeface pairing, a
  palette and a density, drawn on fictional data, before any story is laid out. A mockup MUST NOT
  carry his data. Terry often follows the session from his phone, so each direction SHOULD be a
  self-contained HTML file of `/pace` and the flight list, sent to him with `SendUserFile` so that it
  renders where he is, and he SHOULD see it at both a phone's and a computer's width.
- **Where the fonts come from.** Self-hosted font files in `static/` under an open licence, such as
  the SIL Open Font License, or a font service. A service would tell a third party of every visit,
  so self-hosting is the likely answer. A file in `static/` is served before the Worker's token
  check, which is allowed only because a font carries no personal data (AGENTS.md, Privacy).
- **Light, dark or both.** Whether the app follows the system's dark mode.
- **How the styles are written.** Plain CSS with custom properties in the app's own files, or a CSS
  framework, which would be a new dependency for a small app.
- **What must not break:** `/pace` and `/years` MUST still not scroll sideways on Terry's iPhone, and
  wider type changes that; the shell check and the no-server-load spec MUST still pass; text MUST
  keep enough contrast to read.

## Later epics

- **v1.03 Burndown rate (#40).** Its first turn SHOULD settle what the rate measures (card #40 has
  1.0 as the ideal straight line that reaches the target on December 31; which target, whether
  booked flights count, and what a year shows once its target is met are Terry's to say), where it
  shows (`/pace` only, or `/years` too), and whether the API keeps its date (README, Stack, the API
  row: a new method or a breaking change gets a new date, and a new optional field keeps it). Every
  figure MUST come from the API's `asOf` and saved data, never the browser's clock. v1.04's graph,
  v1.05's recovery estimate and v1.06's confidence projection build on the rate, so it SHOULD be
  settled with them in mind.
- **v1.05 Pace insight (#84)** will need Terry to say what "his own history" means: which years or
  which window, and what a cabin with no past flights shows.

## Working knowledge for the next architect

Everything under this heading in the earlier handoffs still holds. These are new from v1.1:

- **A new page MUST be added to `PATHS` in `scripts/page-paths.js` and to
  `scripts/check-pages-405.js`**, and a page that shows a value derived from the seed SHOULD add
  that value to `SEED_ONLY` in `scripts/shell-verdict.js`, so that the shell check can see a leak on
  it. The shell check and the contrast check both import `PATHS` from `scripts/page-paths.js`, and
  the new page's `h1` MUST be added to `HEADINGS` in `scripts/check-contrast.js`. A check that finds nothing MUST first be shown to find something: #105's first review found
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
> `~/MileageDollarTracker`. Pull main, then read AGENTS.md, README.md and docs/handoff-v1.02.md in
> full, then the working-knowledge sections of docs/handoff-v1.1.md, docs/handoff-v1.0.md and
> docs/handoff-v0.08.md. Load the board credentials and read epic card #111 (v1.02 Visual design).
> I'm saying go on v1.02: settle the first-turn questions in the handoff with me one at a time,
> showing me the design directions to choose from, then lay out v1.02's stories on the board, add
> the `v1.02` milestone and tell the keeper to start the reporter, and start one Opus/high dev lead
> titled "MDT v1.02 dev lead (EC2)".
> Walk any step of mine one per turn.
