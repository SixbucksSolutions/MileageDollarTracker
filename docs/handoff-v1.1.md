# Architect handoff: v1.0 done, v1.1 next

Written by the architect on 2026-12-13, after Terry approved v1.0, for the architect session that
works v1.1. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this
file holds the state and the working knowledge that neither records. The earlier handoffs,
[handoff-v1.0.md](handoff-v1.0.md), [handoff-v0.08.md](handoff-v0.08.md),
[handoff-v0.06.md](handoff-v0.06.md), [handoff-v0.05.md](handoff-v0.05.md),
[handoff-v0.03.md](handoff-v0.03.md) and [handoff-v0.02.md](handoff-v0.02.md), still hold working
knowledge and SHOULD be read with this one.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **v0.01 to v1.0 are approved.** Terry approved v1.0, epic #10 with #82 and #89 to #95, on
  2026-12-13, after his iPhone demo (#95) passed. Card #10 holds the dev lead's epic report. The
  board was not reachable from the host when this was written, so the architect took the Completed
  moves on Terry's word.
- **The app is live at `https://statustracker.sixbuckssolutions.com` alone**, attached to the Worker
  as a Workers Custom Domain. Its `workers.dev` route and preview URLs are off, and both Access
  applications cover the custom domain alone: the main one on the whole hostname, AUD tag
  `2c9147151c61070eb75ab9f30f4320a04545830b33fd67b8c98c06ecb2cde36c`, and "Mileage Dollar Tracker
  export" on `/api/*/export` and `/api/*/export/*`, AUD tag
  `535e79157015923240a390ab672b65d1f3dacfcc5865098396232d40ed5f10e0`. Neither is a secret, and both
  are in `cloudflare.config.ts`.
- **The domain is set in one place**, `custom-domain.json`, which `cloudflare.config.ts`, the
  workflows and `scripts/app-hosts.js` read. sixbuckssolutions.com's zone and its registration are
  both on Cloudflare now (#89, #92). The zone's other records belong to Terry's mail and other
  projects, and their names and values MUST NOT appear in the repository, on the board or in a
  message.
- **The token `CLOUDFLARE_API_TOKEN` has Zone Read and Workers Routes Edit on
  sixbuckssolutions.com** besides its account permissions (#89).
- **A backup runs every day at 9:17 UTC** to the private R2 bucket, and every page's footer warns
  when the newest is more than 2 days old (#90).
- **swimcoach shows no MDT milestone.** `scripts/milestones.json` lists none, the keeper stopped
  `v1.0`, and the reporter is stopped. It MUST be running again before v1.1's first milestone is
  added (AGENTS.md, "Status on Terry's phone").
- **No dev lead is running.** "MDT v1.0 dev lead (EC2)" was archived on 2026-12-13, with Terry's OK.
- **The open epics are v1.1 to v1.6, cards #83 to #88**, in the order Terry kept on 2026-12-12: v1.1
  Single-page app (#83, into which #63 was folded), v1.2 Pace insight (#84, with #40), v1.3
  Confidence and what-ifs (#85), v1.4 Flight costs (#86), v1.5 Phone layout and visual design (#87)
  and v1.6 Upkeep in 2027 (#88, with #81). None has its stories laid out.
- **One gap is deferred and has no card of its own:** the footer shows no warning when the newest
  backup's name is dated more than 5 minutes in the future, which the restore drill fails on. It is
  recorded on #90. The architect SHOULD offer Terry a card for it under the epic he picks.

## Starting v1.1

Card #83 and the README's v1.1 row are the plan: every page drawn in the browser from the JSON API,
so that the API is the app's only path to its data, and an optional `Idempotency-Key` on the flight
`POST`. The demo is every page working as before, loaded through the API, and a retried add saving
one flight. Its stories MUST NOT be laid out until Terry says so. These are the questions the first
turn SHOULD settle with him, one at a time:

- **How server-side rendering goes off.** Today each page's first load is drawn on the Worker from
  D1, and later moves are drawn in the browser. The likely shape is `ssr = false` for the whole app,
  with each page's `load` calling the API through `fetch`. The app shell MUST carry no personal
  data, and every page and API route MUST still check the Access token (AGENTS.md, Privacy). A
  prerendered shell is allowed only because it carries no personal data.
- **Which reads the API lacks.** The forms already save through the API. Every page's reads, the
  footer's schema version and latest backup date, and the import's preview need API routes, and the
  API's date rules decide whether new routes need a new date. The architect SHOULD list the gaps
  from `src/routes` before the first story.
- **The idempotency key's storage and lifetime**, such as a D1 table of keys with the flight each
  created, and how long a key is kept. It MUST stay optional, so the API keeps its date.
- **What the phone guard and the deploy checks look for.** CI's WebKit guard for `/pace` and
  `/years` waits for content that will now arrive after a fetch. `deploy-access-verdict.js` and
  `workers-dev-gone-verdict.js` recognise the app's page by `PAGE_MARKS`, which a client-drawn shell
  MAY no longer carry; their specs MUST be kept true.
- **A static site rebuilt on each write stays turned down** (README, Stack); this epic is not that.

## Working knowledge for the next architect

Everything under this heading in the earlier handoffs still holds. These are new from v1.0:

- **The board is reachable from the host only while Terry is connected over SSH**, because it is
  forwarded from his laptop. When `localswim` says the board is unreachable, the architect stops
  board work and says so, and records what it would have written once the board is back.
- **The bot cannot move a card straight from Ready For Work to Ready For Review.** It goes through
  In Progress first. A card in Backlog goes to Ready For Work, then In Progress.
- **swimcoach milestones, in practice:** the architect adds `v<release>` when the epic's first story
  starts, and `v<release>-T<nn>` when the dev lead or Terry starts a turn's first story, with
  `start` as UTC text and a `cap_hours` it judges. It removes a turn when its last story reaches
  Ready For Review, and the release when the epic leaves In Progress, then messages the keeper
  ("MDT Agentspace keeper (laptop)") each time to pull and, for a removal, to send `stop`. Terry
  MAY raise a cap; on 2026-12-13 he let T04 run past 2 hours. T01 to T03 of v1.0 were never
  milestones, because the reporting rule came mid-epic.
- **A dev lead may put the architect's call to its reviewers.** On #94 it asked reviewers to weigh
  whether Deploy should read the export's Client Secret, and later how the Access PR's Deploy
  could pass before Provision ran. The architect SHOULD answer such a question itself, at once, and
  the dev lead records the ruling on the story's card.
- **Deploy MUST NOT read `ACCESS_EXPORT_CLIENT_SECRET`** (architect, 2026-12-13, on #94). It reads
  `ACCESS_EXPORT_CLIENT_ID` only to check it and upload it as the Worker secret, as since #79.
- **Provision refuses to write unless the `workers.dev` route and previews are off**, and never
  creates an Access application whose AUD tag `cloudflare.config.ts` records; it fails instead, with
  nothing written. A Provision that finds nothing to change logs Unchanged for all four Access
  objects.
- **Cloudflare answers a `workers.dev` hostname that no Worker serves in two forms, chosen by
  compression** (found 2026-12-13): the text `error code: 1042` to a client that sends no
  Accept-Encoding, such as curl, and its HTML page "There is nothing here yet" to a client that
  accepts gzip, br or zstd. Node's `fetch` always gets the page, even with `accept-encoding:
  identity`. A check of an edge answer SHOULD be run from the host with the same client as the
  workflow before it is trusted.
- **A check that sends a request to the live app SHOULD be tried from the host before its PR
  merges**, with no credentials, when it needs none. #71's no-login check failed on its first live
  run although the state was right; trying it from the host first would have saved PR #72.
- **Terry's own steps are walked one per turn**, each with a screenshot back, and recorded on the
  card with no value from the screen. His iPhone browser is Chrome.
- **Every line of code in this project was written by Claude, and Terry runs none of his own**
  (Terry, 2026-12-14: "there is no code you haven't written, you're all of this project"). A story
  MUST NOT assume a script, file or job of his outside the repository, and a story that would
  change one MUST first find it in the repository or on an earlier card. #104 was laid out to move
  an unattended export script that does not exist, which #93 had already recorded, and is OBE.
- **The laptop's time zone was Eastern on 2026-12-13.** Times shown to Terry are read from the
  system each time, never assumed.

## Prompt for the next architect session

Terry MAY paste this into a fresh or cleared architect session on the host:

> You are "MDT Architect (EC2)" on the Mileage Dollar Tracker agentspace host, in
> `~/MileageDollarTracker`. Pull main, then read AGENTS.md, README.md and docs/handoff-v1.1.md in
> full, then the working-knowledge sections of docs/handoff-v1.0.md and docs/handoff-v0.08.md. Load
> the board credentials and read epic card #83 (v1.1 Single-page app) and card #63 under it. I'm
> saying go on v1.1: settle the first-turn questions in the handoff with me one at a time, then lay
> out v1.1's stories on the board, add the `v1.1` milestone and tell the keeper, and start one
> Opus/high dev lead titled "MDT v1.1 dev lead (EC2)". Walk any step of mine one per turn.
