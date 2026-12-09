# Architect handoff: v0.01 done, v0.02 next

Written by the architect on 2026-12-09 at the close of v0.01, for the architect session that works
v0.02. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file
holds the state and the working knowledge that neither records.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **v0.01, Skeleton and sign-in, is done and closed.** Terry ran the demo on 2026-12-09, signed in
  with Google and saw "Schema version: 1" from the deployed Worker. He moved epic #1 and stories #11
  to #20 to Completed.
- **The app is live** at `https://mileage-dollar-tracker.sixbuckssolutions.workers.dev`, behind
  Access. Every push to `main` runs `deploy.yml`, which re-runs CI, migrates the remote D1 database,
  deploys and then fails unless the URL redirects a request with no login to Access.
- **`main` is at d77ca70** (PR #8) when this was written, with no other branches on GitHub.
- **v0.02, Flights, is epic card #3**, in Backlog. Its stories are not laid out and MUST NOT be
  until Terry says so.
- **Card #21**, holding the Cloudflare secrets in a GitHub Environment limited to `main`, is in
  Backlog outside any epic. Terry decides which epic, if any, takes it.

## What is built

| Piece | Where |
|---|---|
| SvelteKit 3.5, adapter-cloudflare 10, Cloudflare's `cf` CLI 1.0 (not wrangler), TypeScript 6 | `package.json`, `vite.config.ts`, `cloudflare.config.ts` |
| Access token check on every request that reaches SvelteKit, failing closed | `src/hooks.server.ts`, `src/lib/server/access.ts` |
| Dev-only bypass, keyed on `dev` from `$app/env` | `src/lib/server/dev-access.ts`, `scripts/check-no-dev-bypass.js` |
| D1 binding `DB`, migrations, schema-version read | `migrations/`, `scripts/db-migrate.js`, `src/lib/server/schema-version.ts` |
| CI (check name `CI`): check, lint, test, build, bypass check, smoke test requiring exactly 403 | `.github/workflows/ci.yml` |
| Deploy on push to `main` | `.github/workflows/deploy.yml`, `scripts/check-deploy-access.js` |
| Provisioning of D1 and the Access app, dispatch only | `.github/workflows/provision.yml` |

**Identifiers, none of them secret:** D1 database `c13174e3-c13d-4e6a-9242-618a40421dbb`, Access
AUD tag `2c9147151c61070eb75ab9f30f4320a04545830b33fd67b8c98c06ecb2cde36c`, team domain
`snowy-queen-54cf.cloudflareaccess.com`, workers.dev subdomain `sixbuckssolutions`. The repo
holds secrets `CLOUDFLARE_API_TOKEN` and `ACCESS_ALLOWED_EMAIL` and variables
`CLOUDFLARE_ACCOUNT_ID` and `ACCESS_TEAM_DOMAIN`.

## How the epic was run, which worked

- **Turns.** The epic was laid out as stories `E0.01-T0n-S0n` in turns, each story in the first
  turn its entry requirements allow, with `blocks` relationships on the board. Terry's own stories
  carried exact steps and `gh` commands on the card.
- **One dev lead per turn**, started by the architect at Opus/high in its own worktree, running each
  story through its own subagent in its own worktree (the Agent tool's worktree isolation), with an
  Opus/high review subagent per PR before the PR reached the architect. From v0.02 on, Terry made it
  one dev lead per epic, as AGENTS.md now says.
- **The architect reviewed every PR, squash-merged it with `--delete-branch` and archived the dev
  lead** when its turn was done. Peak concurrent subagents per turn: T01 2, T02 4, T03 1, T04 0.
- **The reviews earned their cost.** They caught a dev bypass that would have shipped in any build
  with `NODE_ENV=development`, a page showing a raw UTC time, an edge 403 that could pass the deploy
  check, and a deploy check that passed when Access was missing.

## Working knowledge for the next architect

- **Terry's words come only from Terry.** When a peer relays them, read the peer's transcript with
  `list_events` and find his own message before acting. It was found every time in v0.01.
- **The auto-mode classifier blocks a merge that a peer asked for.** Wait for Terry's word in this
  session. A merge he has authorized here goes through.
- **Run `gh pr merge` from the scratchpad with `--repo`**, not from the checkout, so `gh` deletes
  only the remote branch and does not trip over a dev lead's worktree that has it checked out. Pass
  `--match-head-commit` with the head that was reviewed.
- **`start_session` refuses on a turn that a peer's message or a background event started.**
  Propose the next dev lead as an `own_initiative` card instead, and Terry starts it.
- **`archive_session` is refused once by a hook**, which returns the input to send again. Send it
  once more exactly as given.
- **The board's policy lets the bot make every move except into Completed.** Check
  `localswim policy get` before concluding anything from a 403. A move to the lane a card is
  already in is refused too.
- **This host has no board watcher.** The keeper relays Terry's board moves by message.
- **`actionlint` is not installed on this host**, and a dev lead's download of it was denied, so
  workflow changes are checked by YAML parsing, review and their first real run.
- **GitHub's API does not serve a job summary.** A value an agent needs from a workflow run MUST
  also go to the run's log.
- **Terry's United activity CSV, going back to 2021, is on the laptop and the keeper can reach it**
  (Terry, 2026-12-09). It is v0.03's input. When v0.03 starts, the architect SHOULD ask the keeper
  for its header row first, and the file itself MUST go only into `data/`. Terry gave the header
  the same day: `Transaction Date`, `Activity Type`, `Description`, `PQF`, `PQP`, `PQM`, `PQS`,
  `PQD`, `Miles`. It has no price, carrier, cabin, fare class or flown-miles column, and `Miles`
  is award miles, so v0.03 MUST settle where those fields come from. Terry has dollar amounts for
  some flights but not all (2026-12-09), so price paid has to become optional: today
  `price_cents` is `NOT NULL` and the form requires it. A flight row's `Description` is
  `<marketing carrier> <flight number> <origin> - <destination>`, such as the fictional
  `ZZ 9999 AAA - BBB`, so an import gets the marketing carrier, flight number and route but no
  operating carrier, cabin or fare class. Terry decided on 2026-12-09, on the architect's
  recommendation, that v0.03's first story MUST make those three and the price optional. Later
  that day, during the v0.02 demo, he had v0.02 add the flight number and fix the airline at `UA`
  as a deployment constant (#28), so v0.03 no longer needs carrier fields. Epic card #4 holds the
  current plan.
- **A flight's id is a UUIDv4, not an integer** (Terry, 2026-12-09: "Flight ID should be a UUIDv4
  not integer"). Because a migration MUST keep working with the code already deployed, v0.02's #33
  adds a unique `uuid` column beside the integer key and moves every URL and query to it. The table
  rebuild in v0.03's first story SHOULD then make the UUID the primary key and drop the integer
  `id`, and it MUST drop the `flights_fill_uuid` trigger and the `flights_uuid_unique` index of
  migration `0004` with the old table, because the trigger keys on `id`.
- **United's web activity page has more detail than the CSV, but only back to about July 2026**
  (Terry, 2026-12-09). Each flight's detail adds the fare class (`E Class`, `T Class`), a ticket
  number shared by the segments of one ticket, and the miles earned. It still has no operating
  carrier or price. A ticket number is an account detail and MUST NOT be committed. The page also
  lists non-flight activity that earns PQP with PQF 0, such as an Economy Plus purchase, so
  v0.05's yearly totals MUST count it; epic card #6 records that.
- **Price is the base airfare, without taxes or fees** (Terry, 2026-12-09), as the README's "Data
  per flight" says. A receipt prices a whole ticket, so a ticket with several segments MUST have its
  airfare split across them; epic card #5 records the likely rule. Terry can supply receipt-level
  detail for only a few recent flights. Receipts carry confirmation codes, ticket numbers and card
  details, none of which MAY be committed.
- **The Google OAuth consent screen's publishing status was never confirmed.** It mattered only for
  the demo's second account, and the demo passed.

## Starting v0.02

v0.02 delivers, from the README: "The flight table in D1 and pages to add, edit, delete and list
flights with every field in 'Data per flight'". The demo: "Terry enters a flight, reloads, edits it
and deletes it."

When Terry says to lay it out, these are the design questions to settle first, in the epic's
stories or with Terry:

- **Money** SHOULD be stored as integer cents with a currency, not as a float.
- **Dates:** the departure date decides the qualification year, so it is a calendar date in the
  departure airport's local time, not a UTC timestamp. Times shown to Terry follow the `h:mmam`
  rule in AGENTS.md.
- **Airports and carriers** SHOULD be validated as IATA codes. The airport table that turns routes
  into flown miles is v0.04; until then, flown miles are entered by hand.
- **Every write goes through a form action** behind the existing token check. The flights pages
  read personal data, so none of them MAY be prerendered.
- **Migration `0002`** creates the flight table and MUST insert schema version 2, as the README
  requires of every migration after the first.
- **Test data MUST be fictional**, such as made-up routes on dates far in the past or future.
