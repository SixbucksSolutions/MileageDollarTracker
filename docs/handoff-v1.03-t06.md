# Architect handoff: v1.03 built, its demo half done

Written by the architect late on 2026-12-15, when Terry stopped for the night and asked for the lease
to be released and the host stopped. It is for whoever picks v1.03 up, the same architect session or
a new one. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan.
[handoff-v1.03.md](handoff-v1.03.md) holds earlier working knowledge, and its state and to-do list are
superseded by this file.

RFC 2119 keywords; the capitals are load-bearing.

## Where things stand

- **Every building story of v1.03 (#40) is merged, deployed and in Ready For Review:** #133 to #137
  and #141 to #145. The epic report, with every leftover, is in the comments on #40.
- **Only Terry's demo is left, #138, which is v1.03-T06.** It is in Backlog. On his iPhone `/pace` has
  passed. Still to do, one step per turn: `/years` on the iPhone, where #145 took the navy tab off;
  then `/pace` and `/years` on his PC.
- **`scripts/milestones.json` lists `v1.03` only.** When the demo resumes, the architect MUST add
  `v1.03-T06` with #138, tell the keeper, and move #138 to Needs Terry.

## Next, in order

1. The keeper takes a lease and messages the architect, whose session survives the host's stop.
2. The demo, as above. Terry MUST NOT be asked to look at two things in one turn, and reads on his
   phone, so messages to him SHOULD be short.
3. #138 and then #40 move to Ready For Review, and Terry approves the epic. Then the dev lead deletes
   the `v1.03-s*-screenshots` branches and is archived with Terry's OK, and the `v1.03` milestone ends.
4. v1.04 Pace graph (#108). Terry settled its design from mockups and then said "Not yet" to laying
   out its stories, so they MUST NOT be laid out until he says so. The card holds the design, and the
   attachments whose names end in `-2` are the newest. One question is still open there: how to treat
   PQP activity that comes once a year.

## Working knowledge

- **`path` is `pqp` whenever a tier is met both ways,** so nothing SHOULD be worked out from `path`
  alone. The safety margin was, until #144.
- **The straight-line projection stays until v1.04,** whose estimate from monthly rates replaces it on
  the badges as well, so that a page never gives two answers.
- **Every push to `main` deploys, docs included,** and takes 6 to 15 minutes. A docs push just before a
  merge makes the merge wait.
- **Terry's own figures come up in demo talk.** They MUST NOT reach a card, a commit or a test. The
  cards say what passed, not the value.
