# Architect handoff: v1.04 built, its demo next

Written by the architect on 2026-12-16, when Terry asked for the host to stop once v1.04's building was
done. [AGENTS.md](../AGENTS.md) holds the rules and [README.md](../README.md) the plan; this file holds
the state. Its ids, lanes, commands and working knowledge are in
[handoff-v1.04.md](handoff-v1.04.md), which still holds for those and is superseded for the rest.

RFC 2119 keywords; the capitals are load-bearing.

**Overtaken on 2026-12-17:** the demo passed, with two stories that Terry asked for there, #159 and #160, and
Terry approved v1.04 and moved its cards to Completed. He answered the open points: the margin's fix goes to v1.05 as
card #161, and flights stay projected from the last booked one, with card #158 for the effect of a late
booking. The dev lead is archived, and its final report on #108 lists every leftover. The restore
drill passed on schema version 8; its first run that day could not delete its scratch database, and the second
deleted it, as the drill is built to.

## Where things stand

- **Nine of v1.04's ten stories are merged, deployed and in Ready For Review:** #140 and #148 to #155.
  Only Terry's demo, #156, is left, and the epic's card, #108, stays in In Progress until it passes.
- **No PR is open and nothing is being built.** The dev lead, `MDT v1.04 dev lead (EC2)`, is not archived,
  because the epic is not finished. It survives the host's stop, and takes any story the demo adds.
- **`scripts/milestones.json` lists `v1.04` alone.** `v1.04-T03` is removed.
- **Terry asked on 2026-12-16 for every lease to be released** once the work was committed. The keeper
  takes a new one before the architect's next session. The app runs on Cloudflare and needs no host.
- **The dev lead's reports, with every leftover, are in the comments on #108.**

## Next, in order

1. When Terry is ready for the demo, move #156 to In Progress, add `v1.04-T04` with ticket 156 and a cap
   of 2 hours to `milestones.json`, push, and tell the keeper.
2. Walk him through #156's steps, one per turn. Record only which steps passed, never a value.
   - He MUST reload any tab left open first: the API's date changed to `2026-12-16`, and an old tab
     says that the app was updated.
   - Ticking `Annual recurring` on his once-a-year rows is the first step. He MAY have done it already.
     Until he does, those rows count in his monthly activity rate, and the badges can look too good.
3. Settle the two open points below with him during the demo.
4. When the demo passes, close the epic: #156 and #108 to Ready For Review, the milestones removed and
   the keeper told, and the dev lead archived. Terry moves the cards to Completed.
5. v1.05 Pace insight (#84) is next. Its stories MUST NOT be laid out until he says so.

## Open points for Terry

- **A margin and a bar that look as if they disagree.** A tier that has its PQP but is short of
  United-operated flights reads `ON PACE` with a `Projected safety margin` worked out from the PQP it
  has, while its bar's key gives the estimate, so a fictional year showed 66% beside `Projected: 226%`.
  The architect's recommendation is to take that margin from the estimate too, as every other
  `ON PACE` margin is.
- **`/activity`'s `Annual` column shows only at 1024 pixels and wider.** The architect chose this so that
  a phone's list scrolls no further sideways, told Terry, and has had no answer.

## Found on the way

- **The page-load fade failed its test once in CI and passed on a rerun.** Its cause is not known, and
  it may be a real flicker. It is card #157, under v1.05.
- **A change to a rule of the pace needs a new API date,** even when the JSON keeps its shape, because an
  open tab checks the answer with its own copy of the rule. `src/lib/api.ts` says so.
- **Not checked by anyone:** a real iPhone, which the demo covers, a real screen reader, and the restore
  drill on schema version 8, because it last ran on 2026-12-12.
