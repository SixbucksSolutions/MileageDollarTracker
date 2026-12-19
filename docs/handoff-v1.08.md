# Architect handoff: v1.07 approved, v1.08 next

Written by the architect on 2026-12-18, after Terry approved v1.07, for the architect session that works
v1.08. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file holds
the state and the working knowledge that neither records. It supersedes
[handoff-v1.07.md](handoff-v1.07.md). The earlier handoffs SHOULD be opened when a question needs them, not
read at the start.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **v1.07 Flight costs (#86) is approved.** Terry moved it and its 12 stories, #177 to #188, to Completed on
  2026-12-18 ("Approved and moved"). Everything is merged and deployed.
- **v1.07's dev lead, "MDT v1.07 dev lead (EC2)", is archived.** The app refused to archive it, saying it still
  had live work, because its subagents' background tasks were still running long after their PRs were merged.
  Terry stopped them on 2026-12-18 and it was archived. A dev lead SHOULD have no background task left when the
  architect archives it; if the app refuses, its background tasks are the first thing to check.
- **v1.08 Phone layout (#87) is in Backlog** and has no story card. Its stories MUST NOT be laid out until
  Terry says so (AGENTS.md, The board).
- **`scripts/milestones.json` lists no milestone,** and the keeper stopped the swimcoach reporter. When v1.08's
  epic card enters In Progress, the architect adds `v1.08` to the file, pushes it and tells the keeper, who
  restarts the reporter.
- **No PR is open and no dev lead is running.**
- **The lease stays up.** The architect MUST NOT ask for its release without Terry's word.
- **The API date is `2026-12-21`** (card #180). The next free date is `2026-12-22`, or the day's own date if
  that is later.
- **The database is at schema version 11** (`0011_ticket_idempotency_keys.sql`, card #181).
- **#170, in Blocked,** brings `typescript-eslint` back once it accepts TypeScript 7. Its parent moved from
  v1.07 to v1.08 when v1.07 was approved. It does not hold v1.08 up, and MUST NOT be laid out as one of its
  stories while it is blocked.
- **Leftovers with no card:** v1.06's, numbered 1 to 12 in the comments on #85, one of them that a read of one
  year loads every flight and activity row; and v1.07's 4 to 7 in the dev lead's final report on #86, of which
  1 to 3 were closed by #188. One more from the review of #188: `summarizeTickets` still works out each
  ticket's airfare, which the flight list's Ticket cell no longer shows.

## Next, in order

1. Read AGENTS.md, this file, card #87 with its comments, and the README's `v1.08 Phone layout` row and its
   `Phone layout for every page` row under After v1.0.
2. Settle the questions below with Terry, one per turn, each with a recommendation. Record each answer on
   #87 and in the README.
3. Draw a mockup with fictional figures, at the phone's size, in both schemes, and send it before anything is
   built.
4. With his word, lay out the stories, each in the earliest turn its entry requirements allow, with a demo
   story of his at the end. Show him the list by turn in one short message first.
5. Move #87 to In Progress, add `v1.08` and its first turn to `milestones.json`, push, and tell the keeper.
6. Start one dev lead, titled `MDT v1.08 dev lead (EC2)`, with `start_session` in its own worktree, check with
   `get_session` that it is at Opus/high, and brief it to read AGENTS.md, this file and its cards.

## Starting v1.08 Phone layout (#87)

The card's plan, from 2026-12-11, is every page laid out for a phone, such as a stacked block per row in place
of a table, with the demo "Terry uses every page on his phone". Today only `/pace` and `/years` are built for
the phone, and the phone guard (`e2e/phone.e2e.ts`, card #74) checks only them.

**That plan predates a rule that cuts across it.** On 2026-12-15 Terry said "Phone is just for a glance. Any
actual analysis/planning will happen at a real keyboard", and AGENTS.md's Look and feel now says a page on a
phone SHOULD show only what gives peace of mind or asks for action. So the first question is whether v1.08 is
still wanted as planned, and the architect MUST NOT assume it is.

### The pages

`/pace` and `/years` (built for the phone); `/flights`, `/flights/new`, `/flights/<id>`, `/flights/import`;
`/activity`, `/activity/new`, `/activity/<id>`; `/tickets/new`, `/tickets/<id>`; `/export`. The header's
navigation links the main ones.

### What to settle with Terry, one question per turn

1. **Whether v1.08 is still wanted.** The recommendation is to narrow it to what he would do on a phone away
   from a keyboard: add a flight he has just booked, and check or fix one. If he does none of that on a phone,
   the epic is OBE, overtaken by the rule of 2026-12-15, and the record says so.
2. **Which pages.** The recommendation, if he keeps it: the flight list, adding a flight and a flight's own
   page, and nothing else. Import, export, tickets and PQP activity stay computer pages, and on a phone they
   say so in one line rather than scroll sideways.
3. **How a list reads on a phone.** The recommendation is a stacked block per flight with only the date, the
   route, the cabin and the PQP, newest first, and the rest on its own page. The ratios, the price and the
   ticket stay on a computer, as v1.07 settled.
4. **The navigation on a phone.** The recommendation is to keep the header's links and let them wrap, rather
   than add a menu, if they fit at 402 pixels.
5. **The phone guard.** The recommendation is that every page built for the phone joins `e2e/phone.e2e.ts`,
   and every computer page is checked to show its one line and not scroll sideways.

### What the architect decides

- **Function, not looks** (AGENTS.md, The board): the phone layout is function, and MUST stay in v1.02's
  design, with no new typeface, colour or style that a computer page does not have.
- **A field's text stays at 1rem on a phone,** so iOS does not zoom on focus, as `global.css` says.
- **Every new page or state** MUST be in `PATHS` and the contrast check, and MUST pass at AAA in both schemes.
- **No API change is expected.** If one is needed, it gets a new API date as `src/lib/api.ts` says.

## Working knowledge

- **Terry's demos turn into small stories,** run in the demo's own turn beside it. v1.07's demo added one,
  #188, from a width overflow that the dev lead found and the architect raised before the demo.
- **Check every sum on a screenshot he sends,** and say what the figures mean for him.
- **A rule in the README that only Terry can waive goes to him, not into a review.** At #188 the dev lead's
  first fix would have broken the README's equal cell padding; Terry chose it ("Narrow its padding"), and the
  README records the one exception.
- **A card's rule that contradicts an answer Terry gave is the architect's error,** and the review says so and
  corrects the card: #179 first said the cost to book used real prices only, against his Q6 on #86.
- **Messages to Terry SHOULD be short,** because he often reads them on his phone, with one question at the
  end. When he answers "all good" to a list of demo steps, the architect records how it read him, so that he
  can correct it.
- **The account's spend limit can stop every session at once.** On 2026-12-18 T03 stopped on the monthly
  limit; the architect moved the In Progress cards to Needs Terry, he raised it, and the dev lead resumed each
  subagent from its worktree with nothing lost. A subagent that waits on the limit MAY show as running while
  its worktree does not change.
- **The host's disk is 19 GB, and each subagent's worktree holds about 550 MB with its `node_modules`.** On
  2026-12-18 it reached 99% and `npm ci` failed with ENOSPC during v1.08's T01. The architect removed the 12
  worktrees of v1.06's and v1.07's subagents, each clean and its PR merged, with `git worktree remove`, which
  freed about 6 GB. Once an epic is approved, the architect SHOULD remove its subagents' worktrees the same way,
  after checking that each is clean and its PR merged. Growing the disk is agentspace's keeper's, through the keeper.
- **The lanes mean who can move the work** (AGENTS.md, The board).
- **A permission prompt in a session is answered by Terry in that session.** The architect MUST NOT pass his
  choice on as an approval.
- **A dev lead's subagent MUST keep its searches inside its own worktree,** because the home folder holds
  `data/`.
- **Every push to `main` deploys, docs included,** and takes about 10 to 20 minutes. A newer push cancels a
  pending deploy, and its own deploy carries the change.
- **A squash commit names the model that wrote the PR,** such as Sonnet 5.5, in its `Co-Authored-By` line;
  the architect sets the subject and body with `gh pr merge --subject --body` when the default would name
  another.
- **Terry's own figures come up in demo talk and on his screenshots.** They MUST NOT reach a card, a commit
  or a test.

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
- **Forms that work,** with `$B` the board: `localswim card get $B 87`, `card move $B <n> <lane id>`,
  `card create $B -` with JSON of `lane_id`, `owner_id`, `title` and `description` on standard input,
  `card description $B <n> <file>`, `card set-parent $B <n> 87`, `relationship create $B <n> blocks <m>`,
  `comment post $B <n> text "..."`, `comment list $B <n>`, `board get --view lanes $B`,
  `attachment download $B <id> <file>` and `attachment upload --filename <name> $B <n> <file>`.
- **A merge** is `gh pr merge <n> --squash --delete-branch --match-head-commit <reviewed head>`, run from
  outside the checkout with `-R SixbucksSolutions/MileageDollarTracker`.
- **The dev lead's peer and the keeper** are reached with `SendMessage`: the keeper by the name
  `MDT Agentspace keeper (laptop)`, a session by its `local_…` id.
