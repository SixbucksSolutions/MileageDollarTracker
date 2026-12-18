# Architect handoff: v1.06 approved, v1.07 next

Written by the architect on 2026-12-18, after Terry approved v1.06, for the architect session that works
v1.07. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file holds
the state and the working knowledge that neither records. It supersedes
[handoff-v1.06.md](handoff-v1.06.md). The earlier handoffs SHOULD be opened when a question needs them, not
read at the start.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **Terry approved v1.07 on 2026-12-18** ("Approved and moved"), and moved #86 and #177 to #188 to Completed. The schema is at version 11 (`0011_ticket_idempotency_keys.sql`) and the API date is `2026-12-21`. #170, in Blocked, moved under v1.08 (#87). The rest of this section is as it stood when v1.07 started.
- **v1.06 Confidence and what-ifs (#85) is approved.** Terry moved it and its 6 stories, #171 to #176, to
  Completed on 2026-12-18 ("approved and moved"). Everything is merged and deployed. Its dev lead is
  archived.
- **v1.07 Flight costs (#86) is In Progress,** moved by the architect on Terry's word ("move 1.07 epic to in
  progress, write a handoff for 1.07, give me a post clear prompt to card out 1.07 and then fire off the dev
  lead to start work on it"). It has no story card yet.
- **`scripts/milestones.json` lists `v1.07`,** with a cap of 8 hours and no tickets. The keeper had stopped
  the reporter, and restarts it when told the file lists a milestone. Each story card goes into `tickets`
  when it is made, and each turn gets a milestone of its own.
- **No PR is open and no dev lead is running.**
- **The lease stays up.** The architect MUST NOT ask for its release without Terry's word.
- **The API date is `2026-12-20`** (card #172). The next free date is `2026-12-21`, or the day's own date if
  that is later.
- **The database is at schema version 9** (`0009_premium_plus.sql`, card #168).
- **#170, in Blocked,** brings `typescript-eslint` back once it accepts TypeScript 7. Its parent moved from
  v1.06 to v1.07 when v1.06 was approved, because an open card sits under an open epic. It does not hold v1.07
  up, and MUST NOT be laid out as one of its stories while it is blocked.
- **v1.06's leftovers are in the dev lead's final report** in the comments on #85, numbered 1 to 12. None
  has a card. One of them: a read of one year now loads every flight and activity row, which costs more as the
  history grows.

## Next, in order

1. Read AGENTS.md, this file, card #86 with its comments, and the README's `Data per flight` section and the
   `Flown miles` and `Flight ratios` rows under After v1.0.
2. Settle the questions below with Terry, one per turn, each with a recommendation. Record each answer on
   #86 and in the README.
3. Draw a mockup with fictional figures, in both schemes, and send it before anything is built.
4. With his word, lay out the stories, each in the earliest turn its entry requirements allow, with a demo
   story of his at the end. Show him the list by turn in one short message first.
5. Add the stories to `v1.07`'s `tickets` and the first turn to `milestones.json`, push, and tell the keeper.
6. Start one dev lead, titled `MDT v1.07 dev lead (EC2)`, with `start_session` in its own worktree, check with
   `get_session` that it is at Opus/high, and brief it to read AGENTS.md, this file and its cards. The app
   starts a session at once only on Terry's own words, so the architect asks him if it refuses.

## Starting v1.07 Flight costs (#86)

The demo is "Terry enters a ticket with two flights, sees its fare split by PQP, and sees each flight's ratios
and his averages". The README already settles three things: a ticket is one airfare with its flights linked
to it; the app splits the airfare across them in proportion to the PQP United posted for each, with any
leftover cent on the last flight (Terry, 2026-12-10); and a cabin upgrade bought with money is a separate
purchase whose PQP, if any, is PQP activity, while a seat bought with miles has no price and no PQP.

### What the code does today

- **A flight has an optional price, `price_cents` with a `currency`, and an optional `flown_miles`,** both
  typed by hand on the flight form. There is no ticket record.
- **`src/lib/airports.ts` holds every airport's latitude and longitude,** from OurAirports, so a great-circle
  distance can be worked out for any saved route.
- **`src/lib/trips.ts` groups flights into home-to-home trips** (#162). A ticket is not a trip: one trip can
  be several tickets, and the README does not say a ticket MUST be a round trip.
- **Terry's history was imported from his own files** (v0.03). Whether his old flights carry a price is a
  question to ask, not to assume, and his figures MUST NOT reach a card.

### What to settle with Terry, one question per turn

1. **How a ticket is entered.** The recommendation is a ticket page on a computer: he picks flights that have
   no ticket yet, types the base airfare once, and the app splits it by PQP and shows each flight's share
   before he saves.
2. **What a flight's price becomes.** The recommendation is that a flight on a ticket takes its price from
   the ticket's split and cannot be typed, and a flight with no ticket keeps a typed price, so his old
   flights still count.
3. **Flown miles.** The recommendation is the great-circle distance between the two airports, worked out for
   every flight, in place of the typed value, which is then dropped from the form.
4. **Which ratios, and where.** The recommendation is PQP per dollar, dollars per mile and PQP per flight: each
   flight's on the flight list and its own page, and the year's averages on `/years`, all on a computer only,
   because the phone is for a glance (AGENTS.md, Look and feel).
5. **How an average is taken.** The recommendation is the year's totals divided, such as total PQP over total
   dollars, not the mean of each flight's ratio, and only over flights that have a price, saying how many.
6. **His past fares.** Whether he wants to enter tickets for past flights, add prices in bulk by import, or
   start from new flights only. The recommendation follows his answer to 1 and 2.
7. **Currency.** The recommendation is US dollars only, as every price saved today, with a foreign fare
   entered in dollars as charged.

### What the architect decides

- **A ticket's split MUST add up to its airfare exactly, in cents,** with the leftover cent on the last
  flight by date, as the README says, and a test MUST show it for a split that does not divide evenly.
- **A ticket with a flight of zero PQP** still splits by PQP, giving that flight nothing; a ticket whose
  flights all have zero PQP is split evenly. The demo SHOULD show Terry the first case if it arises.
- **A new table and its migration** need the review that #168's got: every row and column kept, and what a
  rollback of the Worker would do.
- **A ratio with nothing behind it,** such as a flight with no price, is left out, never a zero or a dash.
- **Ratios round toward behind:** PQP per dollar and PQP per flight down, dollars per mile up.
- **Every new field of the API needs a new API date** unless it is optional and an older tab ignores it, as
  `src/lib/api.ts` says.

## Working knowledge

- **Terry's demos turn into small stories,** run in the demo's own turn beside it. v1.05's demo added four and
  v1.06's two, and all were live the same day.
- **Check every sum on a screenshot he sends,** and say what the figures mean for him. At v1.05's demo that
  showed a badge reading `ON PACE` with little of the year booked, and a cabin with the wrong name.
- **What a stored value is called is a question to ask, not to assume.** v1.05 named `premium_economy`
  Premium Plus, which he had never flown, while he had used it for Economy Plus. The fix was a rename, then
  a fifth cabin.
- **Messages to Terry SHOULD be short,** because he often reads them on his phone, with one question at the
  end.
- **The lanes mean who can move the work** (AGENTS.md, The board). A card that waits on agents' work is In
  Progress; Needs Terry is only for work that has stopped until he acts.
- **A permission prompt in a session is answered by Terry in that session.** The architect MUST NOT pass his
  choice on as an approval; it tells him where the prompt is.
- **A dev lead's subagent MUST keep its searches inside its own worktree.** A reviewer once ran a search over
  the whole home folder, which holds `data/`.
- **Every push to `main` deploys, docs included,** and takes about 10 to 20 minutes. A merge SHOULD wait until
  no deploy is running; a docs commit MAY wait in the checkout until a deploy has passed.
- **A migration that rebuilds a table** SHOULD be reviewed for every row and column kept and for what a
  rollback of the Worker would do, as #168's was.
- **Terry's own figures come up in demo talk and on his screenshots.** They MUST NOT reach a card, a commit
  or a test. At v1.06's demo the architect copied three of them from a screenshot into #176's description,
  and the dev lead caught it; a card SHOULD describe such a value, such as "three and four digits", instead.

## Ids and commands

- **The board** is `1b4fa946-1b22-493d-8927-df805bb07f22`. Load the bot's credentials first with
  `set -a; . ~/.config/localswim/bot.env; set +a`.
- **Lanes:**

  | Lane | Id |
  |---|---|
  | Backlog | `ca0f8c39-c82f-407f-8a4e-bc83c7c7e4f7` |
  | Ready For Work | `d6101f7d-9278-41c5-9dd2-365d48e45b3d` |
  | In Progress | `d59cda59-8268-4d5d-b621-3934588b9e61` |
  | Blocked | `57d04af9-c3a7-4553-a6fb-30cb4d23064c` |
  | Needs Terry | `99593bff-d939-4fda-9121-0232c4c19959` |
  | Ready For Review | `a8575122-5fa6-4dc4-b6e5-1da00fcd33e4` |
  | Completed | `45578b8e-e756-45da-bd38-b2dfd4285338` |

- **Owners:** Bot `5bb4d8c2-2702-4c70-93e1-e98b5cd683f4`, Terry `3109cf0e-805f-4af2-b180-6cfed1c50ca1`.
- **Forms that work,** with `$B` the board: `localswim card get $B 85`, `card move $B <n> <lane id>`,
  `card create $B -` with JSON of `lane_id`, `owner_id`, `title` and `description` on standard input,
  `card description $B <n> <file>`, `card set-parent $B <n> 85`, `relationship create $B <n> blocks <m>`,
  `comment post $B <n> text "..."`, `comment list $B <n>`, `board get --view lanes $B`,
  `attachment download $B <id> <file>` and `attachment upload --filename <name> $B <n> <file>`.
- **A merge** is `gh pr merge <n> --squash --delete-branch --match-head-commit <reviewed head>`, run from
  outside the checkout with `-R SixbucksSolutions/MileageDollarTracker`.
- **The dev lead's peer and the keeper** are reached with `SendMessage`: the keeper by the name
  `MDT Agentspace keeper (laptop)`, a session by its `local_…` id.
