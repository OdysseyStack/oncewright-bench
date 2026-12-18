---
name: index-it
description: Audits and restructures this project's Claude Code memory store. Use for "index it", "fix the memory index", "MEMORY.md is too big", or when the index passes its size target.
disable-model-invocation: true
---

# Index It

Restructure the memory store for the project this session is in: `MEMORY.md`
becomes a **router** whose hooks are good enough to decide relevance without
opening anything, topic hubs hold the clusters, and each memory says how things
stand now.

It proposes first, and changes the store only when you run it with `apply` or
`retire`. Text that a newer fact replaces is deleted, not marked or moved to an
archive, so no session reads old state as current. Before its first change that
deletes or replaces text, a run copies the whole store to a dated folder beside it
(`<store>` is the survey's `store` field):

```bash
test -f "<store>/MEMORY.md" && mkdir -p "<store>/../memory-backups" && cp -R "<store>/." "<store>/../memory-backups/$(date +%Y%m%d-%H%M%S)"
```

If the copy fails, delete nothing and say so. To restore a deleted file, copy it
from that run's folder in `memory-backups/` back into the store and put its index
or hub line back.

## The three laws

These come from what goes wrong in practice; violating them is how a memory
store rots while looking maintained.

**1. Regenerate, never paraphrase.** Every hook is written from the memory
file's own body. Never from the previous hook, never from another hook, never
from the index you are replacing. Iteratively rewriting a summary from the last
summary is a photocopy of a photocopy — meaning drifts, details invent
themselves, and the corruption compounds silently because each pass looks
locally reasonable. If you have not read the file's body this run, you may not
write its hook: carry the old line through untouched and say so in the report.

**2. Replace and delete.** A memory says how things stand now. When a fact is
superseded, the current text stays and the old text is deleted, so the reader
never has to guess which version is current. Deleting is not paraphrasing:
before old text goes, every fact in it that is still true is carried into the
current text word for word (law 1 still holds). The user's rulings stay verbatim
with their date, and go only when a newer ruling of theirs on the same point
replaces them.

**3. Route by type before topic.** Episodic memories (dated lane state, session
handoffs, "where the PR stands") rank by **recency** — newest first, and the
stale ones are retirements. Procedural and semantic memories (rules,
corrections, vendor facts) rank by **topic** and have no useful recency order.
Mixing them into one ranked list degrades both. Keep them in separate index
sections and never sort them together.

## Run modes

- `/oncewright:index-it` — **propose only.** Survey, read, and produce the plan. Writes
  nothing except the survey output. This is always the first run on a store.
- `/oncewright:index-it apply` — apply the restructure: hubs, hooks, supersessions (the old
  text deleted, after the backup), renames, index rewrite. It deletes no whole file:
  retirements stay proposals.
- `/oncewright:index-it retire` — after the user has approved specific retirements by name,
  delete only those files (after the backup), drop their index lines, and drop or repoint
  each hub link to them, so the survey's `dangling_links` stays empty.

A store kept under older rules may hold an `archive/` folder (the survey does not list it,
so look), files stamped `superseded_by` (the survey's field of that name), or stacked state
blocks marked superseded. The proposal lists the folder and the stamped files as
retirements, and `apply` collapses the stacked blocks to the current one.

Arguments naming a path (`/oncewright:index-it ~/some/repo`) survey that project's store
instead of the current one.

## 1. Survey

```bash
python3 <this skill's base directory>/scripts/survey.py --sessions 20
```

Run it from the project directory (survey.py finds the memory store from the current directory).
When the argument names a path, add `--cwd <that path>`.

Read-only, prints JSON. It resolves the store from the real cwd
(`~/.claude/projects/<the real path, each character that isn't a letter or a digit as a dash>/memory/`),
measures the index
and every hub, checks reachability both ways, flags single-memory index lines
over 200 bytes, and mines the last N transcripts for usage.

If `exists` is false, the session was started from a different directory than
the one that owns the memories — `similar_stores` names the likely one. Stop
and tell the user; do not create a second store.

**Thresholds** (the script reports against these): index target **16 KB or
150 lines**, hard ceiling **24.4 KB or 200 lines** — Claude Code loads only the
first 200 lines or 25 KB of `MEMORY.md`, so past the ceiling the tail of the
file is silently cut out of context and those memories become unreachable. Hub
target **8 KB**. A single-memory index line should be **≤200 bytes**.

Below 8 KB and 150 lines, with no hub over target, nothing unreachable and no
index line over 200 bytes (the survey's `index.long_lines` is empty), say so and
stop, unless the user asked for the hooks to be rewritten.
Restructuring a healthy store is churn, and by law 1 every rewrite costs
fidelity.

## 2. Read the usage evidence

The survey gives two counts per memory, and they mean different things:

- **`opened`** — the file path appeared in a transcript, i.e. it was actually
  read. Real signal.
- **`mentioned`** — the bare filename appeared, which also matches every time
  the index itself is echoed. Near-useless alone; ignore it.

`never_opened` is usually most of the store, and **that is not a retirement
trigger.** A memory whose hook is good does its job without ever being opened.
Use the counts for the opposite purpose:

- Frequently opened → its hook is not carrying enough; the hook is the bug.
  Rewrite it so the next session does not need to open the file.
- Never opened **and** its topic came up in those sessions → the hook failed to
  route. Rewrite it.
- Never opened **and** the topic never came up → candidate for a hub or the
  retirement proposal, decided on content, not on the count.

## 3. Propose (always, before any writing)

Read every file you intend to touch. Produce four lists:

1. **Supersession** — a newer memory or block replaces an older one. Propose
   deleting the older text once its still-true facts are carried forward word
   for word. A file whose name contradicts its body: propose a rename, links
   included.
2. **Duplication** — two files covering one fact. Propose which is canonical;
   any fact only the other holds is carried into it word for word, and the
   other becomes a retirement.
3. **Retirement** — closed lanes, spent pointers, provenance nothing will route
   on, and an `archive/` folder or files stamped `superseded_by`, left by older
   rules. These are deleted from the disk, not only from the index.
4. **Typing and dating** — files missing `metadata.type`, or carrying dated
   state with no `asof`.

On the first run this is the whole output. Present it and stop.

## 4. Restructure (apply mode)

Back the store up first, with the copy line at the top of this file.

**Index layout**, in this order, by law 3:

```markdown
# Memory Index

## Now — live state (newest first)
## Traps that fire often
## Rules and corrections
## Domain topics
## Reference → hubs
```

**Hub rules.** A hub is an ordinary memory file (`type: reference`) whose body
is one line per member, plus frontmatter whose `description` names every topic
inside — recall matches on that description, so a badly described hub buries its
whole cluster. Name hubs for their **topic**, never by number:
`hub-payments-lane`, not `extended-memory-002`. A number carries no routing
information, which forces a read to discover relevance — the exact cost the
router exists to avoid. Split a hub only when it passes 8 KB, and split it by
sub-topic with a new topical name.

**Hook specification.** A hook must answer three things without the file being
opened:

1. **What it is about** — the topic, in the words a future session would use.
2. **What the answer is** — the verdict, state or number. Not that an answer
   exists.
3. **When it fires** — the trigger, if it is not obvious from the topic.

Rules: ≤200 bytes. Present tense. Lead with the conclusion, not the history.
Backtick every identifier, path and symbol. Never write "see inside", "details
within" or "notes on X" without saying what the detail *is*. Keep the ★ severity
convention if the store already uses one.

```
Bad   - [webhook-retry-semantics](webhook-retry-semantics.md) — notes on webhook retries.
Good  - [webhook-retry-semantics](webhook-retry-semantics.md) — ★★★ provider retries 3× over 24 h; dedupe on `event_id`, never on payload hash.

Bad   - [ci-runner-auth](ci-runner-auth.md) — runner setup details.
Good  - [ci-runner-auth](ci-runner-auth.md) — runner has no `.env`; secrets come from the CI vault; re-auth recipe inside, incl. token refresh when a job is re-queued.
```

**Moving a long line out of the index.** If an index line carries content that
may exist nowhere else, append it verbatim to its target file under
`## Index overflow, moved here <date>` *before* shortening the line. Never
delete text you have not confirmed lives somewhere else — a cheap grep for a
paraphrase does not confirm it.

## 5. Frontmatter conventions

Extend the existing schema; do not replace it. Extra `metadata` keys are safe.

```yaml
---
name: <slug matching the filename>
description: <one line; this is what recall matches on>
metadata:
  type: user | feedback | project | reference
  asof: 2026-09-18            # when this was last known true — dated state only
---
```

`type` is load-bearing, not decoration: it decides which index section the
memory routes into (law 3).

## 6. Verify

Re-run the survey. The run has failed unless:

- `unreachable` is empty — every memory reachable from the index or a hub.
- `dangling_links` is empty — no pointer to a file that does not exist.
- `index.over_target` is false (the bytes and the lines both under target),
  and no hub is over target.
- The file count is unchanged, or changed only by hubs you created, renames, and the
  retirements the user approved, each named in the report.

## 7. Report

- Index bytes and lines before → after, and hub count.
- Hooks rewritten from source vs. carried through untouched (law 1).
- The four proposal lists, as decisions the user owes.
- Any threshold still breached, and what would fix it.
- Where the backup is, and each file deleted or renamed.

Never report a store as clean on a survey you did not re-run.
