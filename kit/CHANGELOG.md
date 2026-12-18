# Changelog

All notable changes to this plugin are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). Every entry names the hooks that
changed, because a changed hook changes what a session may do.

## [2.2.3] - 2026-12-14

Hooks changed: none.

### Changed

- The launcher names each session it starts after the repo's folder (Claude Code's `--name`), the
  first and each one after a wrap-up, so `/resume` and the terminal's title tell your repos apart.

## [2.2.2] - 2026-12-14

Two fixes: a session that published an artifact restarts after wrap-up, and CodeRabbit triage no
longer reads a review with findings as having none.

Hooks changed: `wrap-up-stop` (which background tasks hold the relaunch).

### Fixed

- A session that had published an artifact could sit for hours after `/oncewright:wrap-up` without
  restarting. Claude Code watches a published artifact for updates and lists that watch as a
  running background task, and the relaunch waited for it to end. The watch no longer holds the
  relaunch; agents, workflows, teammates, shell tasks and Monitors still do.
- `/oncewright:cr-triage` could take a CodeRabbit review with findings for one with none.
  CodeRabbit changed how it writes the number of actionable comments at the start of December 2026
  and now often leaves it out, and `cr state` printed 0 for every wording but the old one. It now
  takes the highest of the number in any of CodeRabbit's wordings, the findings the review marks,
  and GitHub's own count of its inline comments. When there is none of these it says
  `no actionable count found`, and triage reads the review itself. A pull request that triage
  called ready since 1 December is worth a second look at its CodeRabbit threads.

## [2.2.1] - 2026-12-14

The wrap-up mark is measured against the whole context window again, so on a 1M-token model with
a 400k auto-compact window it comes at 300k tokens, not about 120k.

Hooks changed: `wrap-up-stop` (comments only; the percent the bar leaves it is now of the whole
window).

### Fixed

- The wrap-up mark could come far too early on a 1M-token model. Since Claude Code 2.1.336 the
  status line's `used_percentage` counts against the auto-compact window, which can be smaller
  than the whole window: Claude Code 2.1.334 began rolling out one near 400k tokens on most
  1M-token models, and `/autocompact` sets your own.
  The mark is a percent of the whole window, so with a 400k auto-compact window wrap-up came at
  about 120k tokens instead of 300k. The status bar now counts the last request's input tokens
  against the whole window, and writes that percent for the Stop hook. It falls back to
  `used_percentage` only when Claude Code sends no token counts. The bar runs from a copy in `~/.claude`: as for any
  update, the next session says the copy differs, and `/oncewright:setup` refreshes it.

## [2.2.0] - 2026-12-14

In an automated review loop your session keeps only the wait and the agents' reports, and a
background agent triages each round; triage asks CodeRabbit to review a commit it skipped; and three small fixes.

Hooks changed: `bash-guard` (the push hint's wording), `node-check` (which line it reads as
Node's version).

### Changed

- An automated `/oncewright:cr-triage` loop hands each round's triage to a background agent, as it
  already did the fixes. Your session keeps only the wait, a script that takes no model turns, so
  it stays free between rounds. `bash-guard`'s push hint says so.
- `/oncewright:cr-triage` asks CodeRabbit for one review when it skipped the latest commit, then
  waits again, as it already did for a failed review or a met limit. CodeRabbit reviews pull
  requests into a branch other than the default only when asked. Before, triage reported the
  skip and stopped, as it still does when CodeRabbit skipped the files themselves (path filters
  left none, or there were too many).

### Fixed

- `node-check` reads only a line that is a whole version, such as `v22.1.0` or a prerelease
  `v24.0.0-nightly…`, so a later line that starts like one (`v8 flags…`) is no longer taken for
  Node's version.
- When a change to the trusted commands was saved and only removing its lock file failed,
  `scripts/odyssey.mjs` said the change was not made. It now says the change was saved and names
  the lock file to delete; a change that failed and left its lock behind names the lock too.
- The README says the secrets guard also blocks when its hook exits with an error, for example
  after the plugin's folder is deleted while a session runs; it named only a guard that can't
  start or times out.

## [2.1.0] - 2026-12-08

Helper agents checkpoint at the wrap-up mark, the review loop waits for CodeRabbit by script, and
a launched session can be set to refuse a permission prompt and go on instead of waiting.

Hooks changed: `bash-guard` (the push hint; the commit gate also checks the folder a `cd` moved
to, and sees a commit behind a shell keyword), `session-start` (the stale-copy line names the
launcher's script only when a launcher is installed; a line when a timer waits), `agent-mark`
(new: after every tool call, one more Node start, about 25 ms on the Mac we timed; it reads a
helper agent's transcript, acts only in one, and marks each note it sends with an empty file in
the system's temp folder), `pre-compact` (new: at each compaction, prints what the summary must
keep; reads nothing).

### Added

- `scripts/odyssey.mjs cr state <pr>` prints where CodeRabbit's review of a pull request stands, the
  rounds triaged, the reviews since the last one, and the next findings file's name.
- `bash-guard`'s push hint: on a `git push` from a branch cr-triage has triaged, one line tells
  Claude which command waits for the next review, for a pull request you asked to automate. It
  reads local files only, and agents don't get it.
- **The launcher's deny mode,** a choice at setup, off by default (Claude Code 2.1.319 or newer):
  each session starts with Claude Code's `denyInsteadOfPrompting` setting, so a call that would
  wait on a permission prompt is refused and the session goes on, and wrap-up lists each refused
  call in the next session's handoff, to approve and rerun. `launcher install <name> --deny`; a
  reinstall keeps the launcher's choice.
- `launcher refresh` replaces the script every launcher runs, from any repo; setup runs it after a
  kit update.
- **Helper agents checkpoint at the wrap-up mark.** An agent the Agent tool started that passes the
  mark (300k tokens, taken on a 1M-token window) is told, by the new `agent-mark` hook, to commit
  locally, write a handoff file in `directives/handoff/agents/`, stop and reply
  `CHECKPOINT <path>`, and again every 100k tokens past it. `/oncewright:cr-triage` starts a
  fresh fixer from that file, and wrap-up names it in the next session's handoff. Nothing is added
  to an agent's context before the mark.
- A session started without the launcher is told when timers wait in
  `directives/handoff/timers.md`, one line for Claude and one for you, so `/oncewright:handoff` can
  arm them; before, only the launcher noticed them.
- **What a compaction keeps.** The new `pre-compact` hook asks each compaction's summary to keep
  the plan and its current step, the files, the branch and what is committed, the decisions and
  their reasons, open questions, the checks run and the next step. It helps most where no
  launcher wraps up first. Whether summaries keep more with it is not measured.
- A `/goal` still active when the handoff is written becomes the next session's first task, word
  for word, with a line saying the goal itself didn't carry over: Claude Code starts the next
  session with no goal set, and `/goal <condition>` there turns it back on.

### Changed

- `/oncewright:cr-triage` waits for CodeRabbit with a script instead of looking again itself every
  minute: `scripts/odyssey.mjs cr wait` runs in the background for up to 75 minutes, takes no model
  turns while it waits, and ends with one line. Before, triage gave up after about 10 minutes. A
  review limit is sat out until the time CodeRabbit names.
- A launched session that moved into a git worktree writes its handoff to the repo the launcher
  opened (each session gets it as `ODYSSEY_ROOT`); before, it went into the worktree, where the
  launcher never read it.
- The stale-copy line at session start names the launcher's script only when a launcher is
  installed; before, it named it on every machine with an old copy, launcher or not, and setup
  could refresh it only from a repo with a launcher.

### Removed

- `.github/workflows/claude-security.yml`, the Claude Security scan a pull request to this repo got
  when a maintainer added the `security-scan` label. Pull requests are still scanned before a merge,
  now on the maintainer's machine.

### Fixed

- The commit gate checks the folder a `cd`, `pushd` or `Set-Location` earlier in the same
  command moved to, as well as the one the command started in. Before, when
  `cd <worktree> && git commit` was run from the main checkout, the gate ran on the main
  checkout's files only, so the worktree's commit went through unchecked.
- The commit gate sees a commit behind a shell keyword, such as `if …; then git commit …; fi`,
  `{ git commit …; }` or PowerShell's `if ($?) { git commit … }`. Before, it was not checked.

## [2.0.3] - 2026-12-07

The memory skills keep only current state, and the review loop takes its scope from the pull
request. No hook changed.

### Changed

- **Memory holds current state only.** `/oncewright:remember-session`, `/oncewright:wrap-up` and
  `/oncewright:index-it` rewrite a note in place and delete the text a newer fact replaces. Before,
  they kept it marked superseded, and `/oncewright:index-it retire` moved files to `archive/`; it
  now deletes the files you approve. Facts that still hold are carried forward word for word, and
  your rulings stay as you gave them until a newer one of yours replaces them. Before the first
  deletion of a run, the whole memory folder is copied to `memory-backups/<date and time>/` beside
  it, and a deleted note can be restored from there. A note whose name no longer fits it is renamed.
  On a store kept under the old rules, index-it proposes deleting its `archive/` folder and the
  files stamped `superseded_by`, and collapses state blocks marked superseded to the current one.
- **`/oncewright:cr-triage` takes scope from the pull request.** The PR's description and its
  linked GitHub issues decide what is in scope, with the repo's open plan in `docs/plans/` where
  one exists. Before, the plan alone did.

## [2.0.2] - 2026-12-02

A fix for the review loop. No hook changed.

### Fixed

- **`/oncewright:cr-triage` reads CodeRabbit's check run.** CodeRabbit now reports on a pull
  request's latest commit with a check run, and posts the commit status that triage waited for
  only where check runs are off. Triage could therefore wait out its 10 minutes and stop on a
  pull request that was already reviewed. It now reads the newest check run, or the commit status
  when there is none, and tells a finished review from one that failed, was skipped or met a
  review limit by the report's words.

### Added

- plugin.json links the plugin's privacy policy (`privacyPolicyUrl`), which Anthropic's plugin
  directory asks for.

## [2.0.1] - 2026-11-28

A fix for Windows. No hook changed.

### Fixed

- **Two trust approvals at the same moment both land on Windows.** In CI on Windows with Node 22,
  when twelve `trust approve` runs met at once, some stopped on an error and a lock file could be
  left behind. Windows can answer `EPERM`, `EACCES` or `EBUSY` for a moment on a file that another
  process or a virus scan has open or is deleting, so each step on the trust file and its lock now
  waits those out, as it waits for a lock another approval holds. On macOS and Linux nothing
  changes.

## [2.0.0] - 2026-11-28

The plugin is renamed from `odyssey` to `oncewright`, the name of the project and its repository,
so every command now starts with `/oncewright:`. This breaks the old names: Claude Code keeps no
alias for a renamed plugin's commands, so `/odyssey:setup` and the rest stop working. Hooks
changed only in the commands their messages name: `node-check`, `session-start`,
`protect-managed` and `wrap-up-stop`.

### Changed

- **The plugin's name is `oncewright`.** It installs as `oncewright@odyssey-ai`; the marketplace
  keeps its name, `odyssey-ai`, and the menus still show "Odyssey: oncewright". Every command
  moves with it: `/odyssey:setup` is now `/oncewright:setup`, `/odyssey:handoff` is
  `/oncewright:handoff`, and so on for all 26 skills.
- **What stays the same:** `.claude/odyssey.json`, `.claude/rules/odyssey/`, the stamp on
  kit-owned files, the `ODYSSEY_*` variables, the setup script `scripts/odyssey.mjs` and the files
  it keeps in `~/.claude`, so a repo's setup carries over.
- **The manifest** declares the plugin's icon, a support link (this repository's issues) and a
  documentation link, which Anthropic's plugin directory reads; Claude Code ignores them.
- **The README** says that the kit is built for Claude Code in a terminal, and how an install from
  Anthropic's plugin directory loads (`oncewright@synced`), updates and turns off. Its pin example
  names `v2.0.0`.

### Moving from `odyssey@odyssey-ai`

1. Refresh the marketplace with `/plugin marketplace update odyssey-ai`. Its listing records the
   rename, so Claude Code 2.1.193 or later renames the plugin in your settings and drops the
   `odyssey` install, but doesn't install `oncewright`. A marketplace added at a release tag stays
   on that tag, and Claude Code won't add it again at another: to move the pin, remove it with
   `/plugin marketplace remove odyssey-ai`, which uninstalls the plugin, then add it at `#v2.0.0`
   as the README's pin line shows.
2. Install it: `claude plugin install oncewright@odyssey-ai` (add `--scope project` where you
   installed it there). If `claude plugin list` still shows `odyssey@odyssey-ai`, as an older
   Claude Code leaves it, remove it with `claude plugin uninstall odyssey@odyssey-ai`.
3. Start a new session with plain `claude` and run `/oncewright:setup` in each repo. Don't start
   it with a launcher: until setup refreshes the launcher, it opens a waiting handoff with
   `/odyssey:handoff`, which no longer exists. Setup refreshes the status bar, the spinner tips,
   peek, the wrap-up band and any launcher, which keep the old command names until then; each
   session start names the copies that differ, but not the tips.

## [1.0.2] - 2026-11-25

The secrets guard blocks when Node is missing, and the install steps say what to do when the
plugin's commands don't show yet. Hooks changed: `protect-env`'s three entries in `hooks.json`,
and `node-check`.

### Changed

- **The secrets guard blocks when it can't start.** Its three entries in `hooks.json` (the edit
  tools, Bash and PowerShell, the MCP file tools) carry `"onFailure": "block"`. From Claude Code
  2.1.295, a guard that can't start, as when there is no `node` command, or that times out
  blocks the call instead of letting it through. So without Node every edit and shell command is
  blocked until you install Node.js 22 or later or turn the kit off with
  `claude plugin disable odyssey`. An older Claude Code ignores the setting and lets the calls
  through, as 1.0.1 did.
- **`node-check` says what a missing Node means.** Without a `node` command its notice now says
  that from Claude Code 2.1.295 the secrets guard blocks every edit and shell command, and that
  an older release lets them through; with Node older than 22, that some hooks
  may not work. Both name `claude plugin disable odyssey` as the way to turn the kit off.
- **The Quickstart** says to run `/reload-plugins` when `/odyssey:setup` isn't listed yet after
  the install, and that the one-command install from a terminal needs Claude Code 2.1.292 or
  later.

### Fixed

- **`node-check` reads the version line.** A version manager's shim that prints a warning before
  the version made the check report no `node` command; it now reads the last line that starts
  with `v` and a digit.
- **`/odyssey:setup` reads a blocked `node --version` as no Node.** With the guard blocking, its
  Node check's own Bash call is refused rather than answered.

## [1.0.1] - 2026-11-25

Five fixes, most for changes in recent Claude Code releases. Hooks changed: `wrap-up-stop`,
`session-start`, and a new one, `node-check`.

### Added

- **`node-check`**, a SessionStart hook in plain shell. The kit's other hooks are Node scripts,
  and without Node.js 22 or later they can't start, so they guard nothing. This hook prints
  nothing when `node` is 22 or later; otherwise it tells you that the kit's guards and hooks are
  off in this session and that they need Node.js 22 or later. On Windows it runs under Git Bash,
  which Git for Windows installs; without Git Bash it shows a hook error at each session start.
- **`session-start` names copies an update left behind.** The status bar, peek, the wrap-up band
  and the launcher run from copies setup made outside the plugin, and `claude plugin update`
  leaves those as they were. Each session start, but not a compaction, now shows you the copies
  that differ from this kit version's, and that `/odyssey:setup` refreshes them. When they all
  match, it shows nothing and tells Claude nothing.

### Fixed

- **`wrap-up-stop` waits for a running Monitor again.** Since Claude Code 2.1.329 the Stop hook's
  input lists a Monitor's script as `monitor`, not `shell`, so the launcher could start the next
  session, ending the Monitor, while it still ran. An MCP server's monitor, which the input lists
  with its server, still doesn't hold the relaunch.

### Removed

- **The helper-agent rows.** Claude Code 2.1.323 removed the `subagentStatusLine` setting, so the
  rows the status bar drew for each helper agent no longer show. Setup no longer sets it, and a
  re-run of setup, or `bar remove`, takes the bar out of it where 1.0.0 put it.

### Changed

- **The README asks for the latest Claude Code**, which CI tests every push against, and keeps
  2.1.139 as the oldest release the hooks can start on. It no longer says that a plugin can't
  declare a minimum Claude Code version: Claude Code 2.1.323 added a way to.

## [1.0.0] - 2026-11-24

The first release: the kit as a Claude Code plugin, installed from the `odyssey-ai` marketplace
and fitted to each repo by `/odyssey:setup`.

### Added

- **How work gets made** (`primary.md`, the kit's one always-on rule, under 1 KB: scope,
  deciding instead of asking, git, and how a reply ends): before the first edit of planned work,
  Claude names the files the plan's slice names, with their tests and any file the repo's own
  instructions require for that change (a doc or changelog its CLAUDE.md asks for), and stays
  inside them; any
  other file only after you say yes, and otherwise it is reported as found. An open choice is
  decided, not asked about, unless a wrong guess would be costly to undo. Git waits for you,
  except that while a PR is open, commits to its own branch and normal pushes need no further
  approval; that never covers the default branch, a force-push, a merge or a rebase. A finished
  slice is marked done in its plan, and the reply ends with the result in a few lines, naming
  any file changed outside the scope. What a script can check runs as a hook instead, at no
  cost to Claude's context until it fires: the commit gate and the zsh guard, below.
- **Skills (26):**
  - Review and checks: `/odyssey:cr-triage`, `/odyssey:review-me`, `/odyssey:local-gate` and
    `/odyssey:db-migration`.
  - Planning and design: `/odyssey:grill-me`, `/odyssey:name-it`, `/odyssey:shape-it`,
    `/odyssey:untangle`, `/odyssey:try-it` and `/odyssey:look-it-up`.
  - Building and fixing: `/odyssey:prove-it`, `/odyssey:heal-me` and `/odyssey:mage`.
  - Sessions and memory: `/odyssey:handoff`, `/odyssey:remember-session`, `/odyssey:index-it`,
    `/odyssey:wrap-up`, `/odyssey:make-a-path` and `/odyssey:what-next`.
  - The kit and its docs: `/odyssey:setup`, `/odyssey:audit`, `/odyssey:create-directive`,
    `/odyssey:which-one`, `/odyssey:today-junior`, `/odyssey:write-for-claude` and
    `/odyssey:write-for-me`.

  Claude can start six of them on its own; the other twenty run only when you type them, or
  when another skill reads one by path.
- **The review loop:** a round is triage, then one fixer. `/odyssey:cr-triage` vets each
  CodeRabbit finding into a recorded verdict in a `.resolved` file, adds one line to the PR
  description (a one-way or two-way door, and the blast radius), and, once a round is done, answers each inline finding's thread with its verdict in one line,
  resolving the thread when the finding was accepted or rejected, but not when it was deferred.
  A rejected finding is answered there and recorded in the `.resolved`, never in the code.
  CodeRabbit can save a reply as a learning, so triage names any it saved under a rejection or
  a deferral. The fixer (the same session, a fresh one given the `.resolved`, or one
  agent in an automated chain) makes the accepted fixes directly, commits, which runs the gate,
  and pushes to the PR's branch; the next round starts with triage again.
- **Skills rebuilt from Matt Pocock's library**, each with what the kit kept, added, removed and
  changed, and why, in CREDITS.md:
  - **`/odyssey:grill-me`**, from his `grilling`, `grill-with-docs`, `to-questionnaire` and
    `to-spec`: one question at a time, each answer written to the plan's `## Grilling record`, or
    to `docs/grills/` when no plan is named, before the next question, and picked up from that
    record in a later session. A question only someone else can answer is written down as open,
    naming who to ask.
  - **`/odyssey:name-it`**, from his `domain-modeling`: resolves terms into `GLOSSARY.md` as they
    settle and records decisions that are hard to reverse as ADRs in `docs/adr/`.
  - **`/odyssey:prove-it`**, from his `tdd`: red before green, one vertical slice at a time, at
    seams agreed with you; and, asked whether something is true, a check that could fail and a
    Confirmed, Denied or Can't tell verdict with the command and its output.
  - **`/odyssey:heal-me`**, with his `diagnosing-bugs` merged in: before guessing at causes it
    builds one command that fails on the bug, shrinks the case, ranks falsifiable hypotheses,
    tags its debug lines, and makes the fix directly with a regression test, recording the lesson
    where the next session reads it. It proposes a check (a test, a lint rule, a hook, a gate
    stage) before a written rule when a check could have caught the mistake.
  - **`/odyssey:review-me`**, from his `code-review`: two parallel reviews of the changes since a
    fixed point, one against the repo's written standards and a code-smell baseline, one against
    the plan, reported side by side.
  - **`/odyssey:shape-it`**, from his `codebase-design`: the words and method for deep modules
    and seams, and designing an interface several ways in parallel.
  - **`/odyssey:untangle`**, from his `improve-codebase-architecture`: finds hot spots (from git
    history and the plans' deferred items), ranks deepening candidates, saves them in
    `docs/untangle/` as Markdown and as an HTML page (Tailwind and Mermaid from their CDNs), and
    takes the one you pick into a plan and a grilling.
  - **`/odyssey:try-it`**, from his `prototype`: a throwaway prototype that answers one design
    question, a single HTML page that drives a logic model or several UI variants to flip
    between, on a local branch that is never pushed; its verdict goes into the plan's grilling
    record.
  - **`/odyssey:look-it-up`**, from his `research`: a background subagent reads primary sources
    and saves the findings, each with its source, to `docs/research/`, with an `Unverified`
    section.
  - **`/odyssey:today-junior`**, from his `wait-what`: re-explains the last message in plain
    words, each kit term with the file it refers to.
  - **`/odyssey:write-for-claude`**, from his `writing-for-agents`: how to write skills, rules and
    `CLAUDE.md` so Claude takes the same path every run, and the kit's rule for which skills
    Claude can start on its own.
  - **`/odyssey:mage`**, from his `wizard`: writes a bash script that walks a person through steps
    only they can do, proves each stage with a check, keeps secrets off the screen, and records
    finished stages so a rerun picks up where it stopped.
  - **`/odyssey:which-one`**, from his `ask-matt`: says which skill or chain fits what you want to
    do, and when not to use it; the front door to the skills Claude can't start itself.
- **`/odyssey:write-for-me`**: writes as you. A short setup asks what the writing is for (a bio,
  posts, an article, docs, email), whose voice it is and how long the quiz runs. The quiz asks
  what you do in real situations, such as a 2am outage, a price objection or a joke at your
  expense, since that shows a voice better than asking how you write. Each round is saved as it
  ends, in a voice profile in Claude's memory; the readout gives five traits with the answers
  behind them, and each piece comes back as a few options, each with a reason, and a pick.
- **Finding your place:** `/odyssey:make-a-path`, with `scripts/odyssey.mjs next`, says where you
  are with the work in front of you and the one command that moves it on, read from the handoff
  slot, the branch, CodeRabbit findings files and the plans by fixed rules, first
  match wins; the skill adds the open pull request through `gh`. `/odyssey:what-next`, with
  `scripts/odyssey.mjs open`, lists every open thread in the repo with the file it came from, and
  three to pick up, work that can be lost ranked first.
- **Between sessions:** `/odyssey:handoff write` leaves the next session's opening message,
  naming the `/odyssey:` command it starts with and keeping secrets and personal data out;
  `/odyssey:handoff` reads it once, keeping it in `directives/handoff/previous.md` before it
  resets the slot, and arms the one-shot timers kept in `directives/handoff/timers.md`.
  `/odyssey:wrap-up` closes a session in one short command: it stops the session's scheduled
  jobs, waits for its background agents and any task it lets finish, folding in what they report,
  saves memory and writes the handoff in one step, then
  tidies the memory index without asking when it's past its target.
- **The launcher** (`scripts/launch.mjs`, offered by `/odyssey:setup` under a name you choose,
  one per repo, installed with `scripts/odyssey.mjs launcher install <name>`): a command in
  `~/.local/bin` that opens the repo in Claude Code from any folder. Past the wrap-up mark the
  kit asks Claude to run `/odyssey:wrap-up`; once it has, the launcher ends that session and
  starts the next with `/odyssey:handoff`, so work carries on session after session; the first
  session opens with it only when a handoff message or a timer waits. It reads
  the context from the status bar and from the session's transcript, which has the turn's last
  request before the bar shows it; on Windows it ends Claude Code's whole process tree. Two
  launcher sessions in one repo keep their own flag files, so one's wrap-up never ends the other.
  After three sessions in a row that each wrapped up within 5 minutes of starting, it stops and
  says why, so a session that starts past the mark can't relaunch all night. It refuses
  claude's own flags anywhere on the line, which later sessions would start without, and names
  the settings that cover every session. After wrap-up it gives the session's other Stop hooks
  10 seconds before ending it. `launcher status` and `/odyssey:setup status` name it, and
  `launcher remove` deletes it.
- **Memory within Claude Code's load limit:** `/odyssey:remember-session` checks the memory
  index with index-it's survey (skipped when the index is plainly small), which counts its lines
  as well as its bytes (Claude Code loads the first 200 lines or 25 KB), and past 150 lines or
  16 KB runs `/odyssey:index-it` itself, which proposes a restructure for you to apply.
- **Hooks (10), in exec form:** `session-start` (tells Claude that the session was compacted or
  that a handoff message is waiting, without reading the message to it, and shows you a line
  for a waiting handoff, except after a compaction), `load-log`
  (one line for each instruction file Claude Code loads, for the docs
  check and `/odyssey:audit`), `protect-env` (the secrets guard: edits, Bash, PowerShell and
  the MCP file tools; letter case ignored; the trust file and the approve command guarded;
  fails closed),
  `protect-managed` (edits to stamped kit-owned files), `bash-guard` (before Bash and
  PowerShell: the zsh guard blocks zsh's `${(P)…}` and `${(f)…}`, which Claude Code's safety
  check refuses, and names the plain test to use; the commit gate runs the gate's stages and
  docs stage, every one to its end, before a `git commit`, `git -C <dir> commit` and a commit in
  a chain included, and blocks the commit when one fails), `protect-manifest` (hand edits to
  dependency manifests and lockfiles wait for your explicit approval),
  `protect-append-only`, `post-edit` (format with the repo's own Prettier and ESLint, the
  nearest install up to the git root, then the ESM import check;
  a file in another checkout of the same repo, such as a linked git worktree, is formatted and
  checked with that checkout's config) and `typecheck-gate`
  (the configured command at Stop, while uncommitted TypeScript changes are in the working tree
  of the checkout Claude is in, a linked git worktree included), and `wrap-up-stop` (in a session
  the launcher started: past the wrap-up mark, asks Claude to run wrap-up, never twice in a row,
  and after it, tells the launcher to start the next session once no background agent, workflow,
  teammate or shell task is running, saying what holds it; a quit flag over 15 minutes old that
  no stop held, left by an interrupted wrap-up, is dropped). The two file guards,
  `session-start` and the zsh guard are always on; the commit gate is on wherever the config
  names gate stages (`hooks.commitGate: false` turns it off); `wrap-up-stop` acts only under the
  launcher; the rest are switched on in `.claude/odyssey.json`.
- **Trust for hooks that run code:** the commit gate, `typecheck-gate` and the formatter run
  only after the user approves the exact command for the exact repo, its git worktrees included, with
  `scripts/odyssey.mjs trust approve`. No environment variable grants trust: a CI pipeline runs
  the approve command as one of its steps.
- **`/odyssey:setup`:** the interview, one filled-in proposal you confirm or change (each gate
  stage it proposes is run once first and timed; one that fails on the untouched repo is left
  out, and the slowest, one at a time, until the rest take under about 500 s; the docs check the
  gate runs after them is run too, with an offer to fix what it finds), a dry run, create-only
  writes of the kit-owned rule (stamped and hashed, upgraded on re-run), the project rules, each
  only when the answers name something for it (the sensitive-data rule with where credentials
  live and how to read one without printing it, and the hot-path rule), the config, the handoff
  file and two `.gitignore` lines (`directives/handoff/` and `references/CR reviews/`). A re-run
  also tidies what builds before this release left: it removes the config keys `reviewers` and
  `layer2Owned`, the one change it makes to an existing config, and, where they are untouched,
  their five rule files and their `directives/layer_3_work_orders/` folder (untouched when it
  holds only its placeholder); anything edited is kept and named as yours to delete. `status`
  also says whether a handoff is waiting; and `doctor`, which also fails a setting that silently
  does nothing: a typecheck gate with no command, a `srcDirs` or `testDirs` entry that is no
  folder in the repo, `formatOnEdit` without Prettier, a command a hook runs that isn't trusted
  yet (naming the approve command), a status bar script that is missing
  or differs from this kit version's, and a copy of a mod that is missing or differs. It also
  offers the status bar, the launcher, the spinner tips, peek and the wrap-up band for your
  machine, in the folder `CLAUDE_CONFIG_DIR` names when it is set, and the separate ponytail
  plugin, all in one step of multi-select questions; then the launcher's name, in a question of
  its own that proposes one no command here has yet.
- **The status bar**, offered by `/odyssey:setup`, since a plugin can't turn one on, in up to
  three rows of its own, below any rows of a status line you kept: the `[ODYSSEY]` badge,
  the context bar with its wrap-up mark at 35% of the
  window, never past 300k tokens (`ODYSSEY_WRAPUP_PCT` sets the percent), and
  `wrap up: /odyssey:wrap-up` past it, the model and effort, and the
  session's cost marked as plan or API; whether a handoff is waiting, at the end of that row or
  on one of its own; and the plan's five-hour and weekly limits with
  when each starts again, or a gateway's spend limit, gold from 80%. On a narrow terminal it
  shortens or drops parts to fit. The same script gives each helper agent's row the bar's look.
  It keeps your status line in front, and lives in your user settings and
  `~/.claude/odyssey-statusline.mjs`. It doesn't animate. `scripts/odyssey.mjs bar remove`
  takes it out and puts your status line back.
- **Spinner tips:** tips about the kit's commands and its secrets guard, offered by
  `/odyssey:setup`, beside Claude Code's own; `scripts/odyssey.mjs tips remove` takes them out.
- **The Odyssey theme**, `themes/odyssey.json`, for dark terminals: in `/theme`, and off unless
  you pick it.
- **Peek (experimental)**, `mods/peek/`, offered by `/odyssey:setup`: `/peek <path>` shows a file
  from the repo, its worktrees or a folder you approve in a pane (Markdown, code, tables, JSON,
  PDF and Word text, pictures, audio), `/peek diff` what changed; it refuses the files the
  secrets guard protects, except a `.env`, which opens in an editor with its values masked. It
  needs Claude Code 2.1.288 or newer. `scripts/odyssey.mjs mod install peek` copies it to
  `~/.claude/odyssey-peek` with a copy of the guard it reads its patterns from, and names that
  folder in `CLAUDE_CODE_PLUGIN_DIRS` in your user settings; `mod status peek` and
  `mod remove peek` check and undo it.
- **The wrap-up band** (`mods/wrap-up`, offered by `/odyssey:setup`, installed with
  `scripts/odyssey.mjs mod install wrap-up`): past the wrap-up mark, a band above the prompt
  whose **Wrap up** runs `/odyssey:wrap-up`. It queues one command, since a second queued command
  would be fed in as the answer to any question the first one asks.
- **`scripts/odyssey.mjs docs check`:** the instruction files found by walking the repo, with
  the files they import and when Claude Code loads each, beside the files it loads from outside
  the repo and the load log; then their claims, and those in `CONTEXT.md`, `GLOSSARY.md` and
  `README.md`, checked against the repo (imports, named paths, `npm run` names, ADR citations,
  personal skills shadowing the repo's); it is the gate's `docs` stage, with the repo's own docs
  check (`docs.check`) after it.
- **`/odyssey:audit`:** which instruction files load and when, which rules sit in files that
  never load, which claims the code disproves, which rules contradict each other, and which
  lines break `/odyssey:write-for-claude`'s rules; it reports and edits nothing.
- **The config**, `.claude/odyssey.json`, with its schema `schema/odyssey.v1.json`: among others, the
  gate's stages, the source and test folders, the hooks switched on, the protected files, the
  migration flow, a plan outside `docs/plans/` (`docs.plan`) and the repo's own docs check
  (`docs.check`). The keys `metaSync`, `reviewers`, `layer2Owned`, `docs.roadmap`,
  `docs.deploy`, `docs.deployManifest` and `docs.always`, from builds before this release, are
  no longer read, and a config that has them stays valid.
- **CI** on macOS, Linux and Windows, Node 22 and 24 (on macOS, 24 only): `node --test` over
  every `*.test.mjs` in the plugin, its count checked against the tests the files define, none
  skipped; the two mods' tests with `claude plugin test` on the same three systems, every test
  file run and none failed; `claude plugin validate --strict`, for the kit and for both mods; and
  index-it's survey script compiled, with its size limits tested.
- **Docs:** the README, with credits for Nick Saraev, Matt Pocock and Lauren Tan; `CREDITS.md`,
  with what each skill rebuilt from Matt Pocock's changed and why, and his and Lauren Tan's MIT
  notices; this changelog; `SECURITY.md` with the threat model.
