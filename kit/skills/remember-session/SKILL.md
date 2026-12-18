---
name: remember-session
description: Saves this session's rulings, corrections, state and facts to memory. Use for "update memory", "remember this session", "save session context", or before closing a session.
---

# Remember Session

Sweep the whole session and land everything durable in the persistent memory
directory named in your system prompt (the file-per-fact store indexed by
`MEMORY.md`). The completion bar: every ruling, correction, and state change
from the session is either in a memory file or deliberately skipped as
repo-recorded — nothing left implicit.

## 1. Harvest, by class

Walk the session start to end and list candidates:

- **Rulings and decisions** the user made, with the why behind each (type:
  `project`, or `feedback` when it governs how you work).
- **Corrections** — process feedback, assumptions the user or the evidence
  overturned. Capture the user's own words where they are sharp (type:
  `feedback`, with **Why** and **How to apply**).
- **State changes** to ongoing work: what shipped, what is authored but
  unexecuted, branch/commit state, operator or env actions confirmed done
  (type: `project`).
- **External facts** the repo cannot record: consoles, tenants, vendor
  behavior, dashboard values, CLI gotchas (type: `reference` or `project`).
- **Refuted or stale claims** — anything this session proved wrong in an
  existing memory or a doc the memories point at.

## 2. Filter

Skip what the repo already records (code, commits, tracked docs, CLAUDE.md)
and what mattered only inside this conversation. A near-empty harvest is a
valid result — report it rather than padding.

## 3. Reconcile before writing

For each keeper, search `MEMORY.md` and the memory directory for the file
that already owns the topic:

- An owner exists → **update it** rather than creating a sibling file: its body,
  and its `description:`.
- The session refuted a memory → correct it where it stands, or, when nothing in
  it still holds, delete the memory, its index line and every link to it (after
  the backup below).
- A correction memory already holds, given again this session → memory didn't stop it, so
  also propose the one line for the repo's rules or CLAUDE.md that would, and add it once the
  user says yes.
- No owner → new file per the store's frontmatter schema. Convert relative
  dates to absolute; link related memories with `[[name]]`.
- **A note holds its current state only.** State that changes (where a branch
  or PR stands, running state files) is rewritten in place: the note says how
  things stand now, with the date it was last true. The old text is deleted,
  not marked superseded and not moved to an archive, so the next session never
  reads old state as current.
  - Before the first change that deletes or replaces text, copy the store to a
    dated folder beside it, and delete nothing if the copy fails (`<memory dir>`
    is the store's path):
    `test -f "<memory dir>/MEMORY.md" && mkdir -p "<memory dir>/../memory-backups" && cp -R "<memory dir>/." "<memory dir>/../memory-backups/$(date +%Y%m%d-%H%M%S)"`
  - Before deleting old text, carry forward every fact in it that is still
    true, word for word. Never paraphrase it.
  - The user's rulings stay verbatim, with their date. A ruling is deleted only
    when a newer ruling of theirs on the same point replaces it.
  - A note whose name no longer matches its content is renamed, and every
    `[[link]]` and index line to it is fixed.

## 4. Index

Update `MEMORY.md`: one line per touched memory, hook-first wording — the
next session decides relevance from that line alone. The index carries
pointers, never content.

Then check that the index still fits what Claude Code loads, the first 200
lines or 25 KB of `MEMORY.md`. When the index you just wrote is plainly under
100 lines and 10 KB, that is the check: say so and skip the survey. Otherwise
run `/oncewright:index-it`'s survey from the project directory:

```bash
python3 <this skill's base directory>/../index-it/scripts/survey.py --sessions 0
```

Its `index` object gives the `bytes` and the `lines`, and whether they are past
the target (16 KB or 150 lines: `over_target`) or the ceiling (24.4 KB or 200
lines: `over_ceiling`). Past the ceiling the tail of the file is silently cut
out of context and those memories stop loading at all — say that plainly, and
name the last few lines as the ones at risk. When `exists` is false, `store` is
not the memory directory you just wrote to, or `python3` is missing, say so in
the report and skip §6. Do not restructure here; that is `/oncewright:index-it`'s job,
and doing it mid-harvest mixes two different kinds of judgment.

## 5. Report

List files created, updated, and deleted, each with a one-line reason, so the
user can audit what memory now claims. Every harvested item traces to a file
or an explicit skip. Give the index's bytes and lines, and name the backup
folder when anything was deleted.

## 6. Past the target, run index-it

`/oncewright:wrap-up` runs §1–§5 and runs the index step itself, in place of this step.

When `over_target` is true, read
`<this skill's base directory>/../index-it/SKILL.md` and run it from its own folder
once the report is out, and say so in the report's last line. That run only
proposes: it writes nothing, and the restructure happens when the user runs
`/oncewright:index-it apply`.
