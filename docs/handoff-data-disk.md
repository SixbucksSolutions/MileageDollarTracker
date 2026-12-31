# Handoff: the checkout moved to a data disk (2026-12-27)

RFC 2119 keywords; the capitals are load-bearing.

## What changed

- **The checkout is at `/data/mileagedollartracker-git-repo/MileageDollarTracker`**, on the lease's own
  disk, from the night of 2026-12-27. The old folder, `/home/ubuntu/MileageDollarTracker`, is set
  aside by `scripts/cutover-copy.py` and MUST NOT be worked in.
- **Every lease line MUST carry `--memory 16` and `--disk mileagedollartracker-git-repo:32`**, on
  agentspace v1.16 and later, as in
  `agentspace lease create --project mileagedollartracker --host architect --resident --platform linux/arm64 --size m --memory 16 --disk mileagedollartracker-git-repo:32 --wait`.
  A lease without them halves the host's memory.
- **A session MUST be started in the new folder.** An old session's saved folder is the old path.

## What the architect finds first

1. Pull main in the new folder, then read AGENTS.md, README.md and this file.
2. Check the board: v1.08's demo (#191) was waiting on Terry when the host last stopped.
3. If the move did not finish, AGENTS.md still names the old folder: the keeper will say so.

## Checked on 2026-12-27

The move worked. The new architect session, in the new folder, found `git fsck --connectivity-only`
clean, all 12 worktrees at their new paths with nothing uncommitted, no commit missing from GitHub, and
the host with 16 GB of memory. This section was committed and pushed from the new folder. Building
and running the tests there have not been tried yet.

## Origin

The move was Terry's word ("Yes, tonight", 2026-12-27) and followed agentspace's decision D223 and
the steps agentspace's architect wrote for this project. The keeper managed it.

## Moved to the replacement host (2026-12-27)

The project runs on a new host with a smaller boot disk. The data disk came across by rsync and was
compared by checksum. The build, check, lint, unit tests and WebKit e2e passed there, and this section
was pushed from that host.
