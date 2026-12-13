# Architect handoff: v0.08 done, v1.0 next

Written by the architect on 2026-12-12, after Terry approved v0.08, for the architect session that
works v1.0. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this
file holds the state and the working knowledge that neither records. The earlier handoffs,
[handoff-v0.08.md](handoff-v0.08.md), [handoff-v0.06.md](handoff-v0.06.md),
[handoff-v0.05.md](handoff-v0.05.md), [handoff-v0.03.md](handoff-v0.03.md) and
[handoff-v0.02.md](handoff-v0.02.md), still hold working knowledge and SHOULD be read with this one.

RFC 2119 keywords; the capitals are load-bearing.

## v1.0 laid out, 2026-12-12

Terry said go on v1.0 on 2026-12-12 and settled the "Starting v1.0" questions below one at a time,
in the architect's session. Epic card #10's comments record the four decisions, and stories #82
and #89 to #95 hold the work. This section supersedes the rest of the file wherever they differ.

- **The domain is `statustracker.sixbuckssolutions.com`.** Terry owns sixbuckssolutions.com, which
  was registered with Route 53, with its DNS there. He is moving the zone to the Cloudflare account
  that hosts the Worker (#89), because a Workers custom domain needs the zone active in that
  account and Cloudflare hosts a subdomain alone only on Enterprise, and the registration to
  Cloudflare (#92). The zone's other records belong to his mail and other projects, and their names
  and values MUST NOT appear in this repository, on the board or in a message. The Agentspace
  Inception keeper confirmed that agentspace neither creates nor depends on any record in the zone.
- **`workers.dev` goes off within v1.0**, once Terry has signed in on the custom domain (#93), so
  that Access covers one hostname (#94).
- **Terry's history is fully entered**, so v1.0 has no data-entry story.
- **The footer warns when the latest backup is more than 2 days old** (#90), the restore drill's
  limit, in plain text.
- **The turns:** T01 #89 (Terry: zone to Cloudflare, token's zone permission), #82 (Provision
  compares the main Access application before it PUTs), #90 (footer warning); T02 #91 (custom
  domain on, behind Access, `workers.dev` still on) and #92 (Terry: registration transfer, which
  blocks nothing); T03 #93 (Terry signs in on the new domain and moves his export script); T04 #94
  (`workers.dev` off, Access on the custom domain alone); T05 #95, Terry's demo on his phone, the
  epic's last story for the dev lead. The epic waits for #92 too before Ready For Review.
- **#91 and #94 each land as two PRs in a fixed order**, so that neither hostname is ever served
  without Access: on the way in, Access covers the custom domain before the Worker answers there;
  on the way out, the `workers.dev` route goes off before Access stops covering it. The architect
  dispatches Provision after each Access PR merges.
- **The token needs Zone, Zone, Read and Zone, Workers Routes, Edit** on sixbuckssolutions.com
  alone, which Terry adds in #89 without changing its value.

## v1.0 state, 2026-12-13

This section supersedes the two above wherever they differ.

- **Done and in Ready For Review:** #89 (Terry moved the zone and gave the token its zone
  permissions), #82 (PR #66), #90 (PR #65), #91 (PRs #67 and #68), #93 (Terry signed in on the new
  domain; his step 3 was OBE, because he has no unattended export script) and #94 (PRs #70, #71 and
  #72). The dev lead's epic report is on #10.
- **The app is served on `statustracker.sixbuckssolutions.com` alone.** The `workers.dev` route is
  off (`workersDev: false`), and both Access applications cover the custom domain alone, with
  their AUD tags unchanged. Deploy checks the route through Cloudflare's API and sends nothing to
  `workers.dev`. Provision refuses to write unless the route is off, never creates an Access
  application whose AUD tag `cloudflare.config.ts` records, and checks the old hostname with a
  request that carries no credentials.
- **Cloudflare answers the old hostname in two forms, depending on compression** (found
  2026-12-13): the text `error code: 1042` to a client that sends no Accept-Encoding, such as curl,
  and its HTML workers.dev page "There is nothing here yet" to one that accepts gzip, br or zstd,
  which Node's fetch always does. Provision's check accepts both, matched narrowly (#72).
- **Deploy MUST NOT read the export's Client Secret** (architect, 2026-12-13, on #94). It reads the
  Client ID only to check it and upload it as the Worker secret, as it has since #79.
- **#95 passed on 2026-12-13** (Terry's iPhone demo) and is in Ready For Review. The dev lead
  "MDT v1.0 dev lead (EC2)" was archived the same day, with Terry's OK.
- **#92 is done:** Cloudflare Registrar lists sixbuckssolutions.com as Active (2026-12-13). Every
  v1.0 story is in Ready For Review, and so is epic #10. **Terry approved v1.0 on 2026-12-13** and
  moved the epic and its stories to Completed. Its
  `v1.0` milestone was stopped when it left In Progress, so `milestones.json` lists none.
- **Deferred:** #90's footer shows no warning when the newest backup's name is dated more than 5
  minutes in the future, which the restore drill fails on.
- **Status reaches Terry's phone through swimcoach** from 2026-12-13 (AGENTS.md, "Status on Terry's
  phone"). `scripts/milestones.json` lists `v1.0`; T01 to T03 were never milestones, and T04's and
  T05's were stopped when their stories reached Ready For Review.

## Where things stand

- **v0.01 to v0.08 are approved and in Completed.** Terry approved v0.08, epic #9 with #62, #71
  and #72 to #80, on 2026-12-12. Card #9's last comment is the epic's report.
- **The app is live at `mileage-dollar-tracker.sixbuckssolutions.workers.dev`**, behind two Access
  applications: the main one on the whole hostname, and "Mileage Dollar Tracker export" on
  `/api/*/export` and `/api/*/export/*`. The Worker checks every token, and it admits the export's
  service token only on `GET` or `HEAD` of the three export resources of API date `2026-12-12`.
- **A backup runs every day at 9:17 UTC** to the private R2 bucket `mileage-dollar-tracker-backups`,
  keeping 90. The footer of every page shows the latest one's date. The first ran on 2026-12-12, and
  the restore drill (`restore-drill.yml`, dispatch only) restored it with matching checksums twice.
- **The thresholds file holds activity years 2021 to 2027**, so 2027's Silver and Gold already show
  on `/pace` and `/years`. 2027's entry was checked on 2026-12-06 against United's "what's new"
  page.
- **The board's open cards are all under an epic** (Terry, 2026-12-12): v1.0 Production (#10), with
  #82 under it; v1.1 Single-page app (#83), into which #63 was folded; v1.2 Pace insight (#84), with
  #40; v1.3 Confidence and what-ifs (#85); v1.4 Flight costs (#86); v1.5 Phone layout and visual
  design (#87); and v1.6 Upkeep in 2027 (#88), with #81. Terry kept that order. No epic after v0.08
  has its stories laid out.
- **No dev lead is running.** The v0.08 dev lead was archived on 2026-12-12, with Terry's OK.
- **A static site rebuilt on each write was considered and turned down** on 2026-12-12. The README's
  Stack section says why; it SHOULD NOT be proposed again without a new reason.

## Starting v1.0

Card #10 and the README's v1.0 row are the plan: the app on its own domain, with all of Terry's
history entered and 2027's tracking live, and a demo of Terry opening it on his phone and seeing his
2027 Silver pace. Its stories MUST NOT be laid out until Terry says so. These are the questions the
first turn SHOULD settle with him, one at a time, starting with the domain:

- **Which domain, and where its DNS lives.** A Workers custom domain needs the zone on Cloudflare
  in the same account. Moving the hostname touches `cloudflare.config.ts` (`workersDev`, a route or
  custom domain), `provision.yml` (both Access applications' hostnames and the export's paths),
  `deploy.yml`'s checks of the `workers.dev` route and of Access, `export-check.yml`, and the
  scripts they run, which build the `workers.dev` hostname: `check-deploy-access.js`,
  `check-export-access.js`, `check-export.js` and their verdict modules. Nothing under `src/` names
  the hostname. The Cloudflare token will likely need a zone permission, which Terry adds himself.
- **Whether `workers.dev` stays on.** The architect SHOULD propose turning it off once the custom
  domain serves, so that Access covers one hostname, and keeping it on only until then. Two live
  hostnames mean two places Access MUST cover.
- **What "all of Terry's history entered" needs.** His flights came in through v0.03's import and his
  PQP activity through v0.05's. The first turn SHOULD ask whether anything is missing, such as
  years or partner activity, and whether that entry is his own step, as #80 was.
- **Whether a stale backup should warn.** Today a stopped cron shows only as an old date in the
  footer and a failing drill. A footer that flags a backup more than two days old is function, and
  small; it MAY join v1.0 if Terry wants it.
- **#82 rides along**, because the domain move changes `provision.yml`'s main Access application
  anyway.

## Working knowledge for the next architect

Everything under this heading in the earlier handoffs still holds. These are new from v0.08:

- **The host stops after an hour with no proof of life,** lease or not (AGENTS.md, Starting work).
  A long watch SHOULD run under `agentspace-touch --`. The keeper starts and resumes sessions; the
  architect asks it to release the lease only when Terry says so.
- **The localswim CLI:** `card list --limit 200` (the limit is at most 200), `card inspect` for a
  card's lane, `card get` for its description, `comment post BOARD TICKET text "..."`,
  `card set-parent`, `card description BOARD TICKET FILE` and `card archive`. A card's comment MUST
  NOT quote Terry's figures, even counts read from a run's log or a screenshot; describe them.
- **Merging:** run `gh pr merge` from the scratchpad, not the checkout, with `--squash
  --delete-branch --match-head-commit <reviewed head>`, then watch the deploy run of the merge
  commit in the background and record the result on the story's card.
- **Every push to `main` deploys**, a docs commit included, and each deploy re-checks that the
  backup bucket is private.
- **Terry's laptop files can be checked through the keeper,** which runs there. Ask it for names,
  sizes, headers, counts and checks only, never a row, as for #80's export files.
- **Terry's iPhone browser is Chrome**, which runs WebKit like every iPhone browser, so CI's WebKit
  phone guard covers it.
- **A dev lead's subagents can act on a message before its correction arrives.** On 2026-12-11 a
  "wind down" reached them before "don't rush" did, and one pushed an empty WIP commit. Send one
  settled instruction rather than one and then its correction.
- **A ruling the architect makes during an epic goes on the story's card** as a comment with RFC
  2119 wording, and into AGENTS.md when it binds later work, as the export token's rules did.
- **Cloudflare Access's path wildcard spans segments,** and a service token on a path Access does
  not admit gets 401, not a redirect. The Worker, not Access, is the exact limit on the export
  token.
- **`cf` 1.0.0 takes D1 SQL only on its command line,** apart from `d1 migrations apply --dir`. Code
  that sends Terry's rows to D1 MUST use the query API with `fetch()` from memory, as the restore
  drill does, never `cf` with rows as arguments.
