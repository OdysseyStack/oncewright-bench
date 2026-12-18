---
name: which-one
description: Says which kit skill or chain fits what the user wants, and why. Use when the user asks which skill or command to use, or how to do something with the kit.
---

# Which one

Built from Matt Pocock's `ask-matt` (mattpocock/skills v1.3.1, MIT); see the kit's
CREDITS.md for what changed.

The user knows what they want to do; name the skill that does it. Three skills answer three
questions: `/oncewright:what-next`, which work to pick up; `/oncewright:make-a-path`, where you are
with it; this one, which tool to use.

## 1. Match the intent

Read the request against the map and give one answer: the skill or chain, why it fits, and when
not to use it. When two rows fit equally, ask one question that tells them apart, with your
recommended answer first. When the answer depends on where the repo stands (a handoff waiting,
findings to triage), run
`node <this skill's base directory>/../../scripts/odyssey.mjs next` from the repo root and let
its rule decide. Each row restates its skill's own description; when they disagree, the skill's
`SKILL.md` wins, and say so.

## 2. The map

| You want to | Use | Not when |
|---|---|---|
| Set the kit up in a repo, or upgrade its rules | `/oncewright:setup` | It's set up and current: `/oncewright:setup status` says so |
| Find which piece of work to pick up | `/oncewright:what-next` | You know the work: `/oncewright:make-a-path` |
| Know where you are with this work, and the next step | `/oncewright:make-a-path` | You need the whole list of open work |
| Stress-test a plan, a design or an idea | `/oncewright:grill-me` | The plan is settled: make its next slice |
| Pin down a fuzzy or overloaded term, or record a decision as an ADR | `/oncewright:name-it` | The words are clear and the design is the question |
| Design a module's interface, or decide where a seam goes | `/oncewright:shape-it` | You don't know which module yet: `/oncewright:untangle` |
| Find where the codebase makes change hard | `/oncewright:untangle` | You already know the module |
| Answer a design question that paper can't settle | `/oncewright:try-it` | A conversation can settle it |
| Have primary sources read while you keep working | `/oncewright:look-it-up` | One fact you can check yourself |
| Build a behaviour test-first, or confirm or deny a claim | `/oncewright:prove-it` | Something broke: `/oncewright:heal-me` |
| Fix something broken: a failing test, a stack trace, a slowdown | `/oncewright:heal-me` | It isn't broken, only unbuilt |
| Review a branch or a finished slice against the standards and the plan | `/oncewright:review-me` | A pull request has CodeRabbit findings: `/oncewright:cr-triage` |
| Triage CodeRabbit's findings on a pull request or in a file | `/oncewright:cr-triage` | No review has run yet |
| Know whether the repo's gate passes, before a push | `/oncewright:local-gate` | One test is enough |
| Change the database schema | `/oncewright:db-migration` | The repo has no migration tool configured |
| Check the repo's instruction files as a whole | `/oncewright:audit` | You're writing one: `/oncewright:write-for-claude` |
| Write a skill, a rule, `CLAUDE.md` or a directive that Claude follows the same way every run | `/oncewright:write-for-claude` | |
| Write a bio, posts, an article, docs or an email in your own voice | `/oncewright:write-for-me` | Claude is the reader: `/oncewright:write-for-claude` |
| Write down a repeatable process as a directive | `/oncewright:create-directive` | It runs once |
| Walk a person through steps only they can do (a dashboard, credentials, a cutover) | `/oncewright:mage` | Claude can do the steps itself |
| Hear the last answer again in plain words | `/oncewright:today-junior` | |
| Close a session: save memory and leave the handoff, in one command | `/oncewright:wrap-up` | |
| Save what this session decided and learned, and go on | `/oncewright:remember-session` | You're ending the session: `/oncewright:wrap-up` |
| Tidy the memory index when it's too big | `/oncewright:index-it` | |
| Leave the next session its opening message, or read the one left for you | `/oncewright:handoff` | |

## 3. Chains

- **An idea to a commit:** `/oncewright:grill-me` → `/oncewright:try-it` for a question that needs
  running code → each slice made directly, test-first with `/oncewright:prove-it` →
  `/oncewright:review-me` → commit, which runs the repo's gate first. Work handed to an agent gets
  a direct brief; work that must last across sessions goes in the plan and `/oncewright:handoff write`.
- **A pull request's review rounds:** `/oncewright:cr-triage` vets the findings, the accepted fixes
  are made directly and pushed, and the next round starts with `/oncewright:cr-triage` again.
- **Upkeep:** `/oncewright:untangle` → `/oncewright:grill-me` on the candidate you pick →
  `/oncewright:shape-it`.
- **Ending a session:** `/oncewright:wrap-up`, which saves memory and then writes the handoff; the
  wrap-up mod offers it once the session passes the wrap-up mark.
