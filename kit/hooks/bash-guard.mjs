#!/usr/bin/env node
// PreToolUse hook on Bash and PowerShell: two checks on a command before it runs and one hint, so
// the rules they carry cost Claude no instruction text until they fire.
//
// 1. The zsh guard, always on, Bash only: a command that uses zsh's (P) or (f) expansion flags
//    is blocked with the plain test to use instead. Claude Code's own safety check refuses
//    those expansions, and a background agent stalls on the refusal; blocking here gives
//    Claude the fix at once.
// 2. The commit gate: a command that runs `git commit` first runs the repo's gate, the way
//    /oncewright:local-gate's gate.md defines it: each `gate.stages` command, then the docs stage
//    (the kit's docs check, then `docs.check` when set), every stage run to its end. A failing
//    stage blocks the call, with the failing stages' names and the end of their output; a
//    green gate lets it through silently. It is on whenever the config names gate stages, and
//    `hooks.commitGate: false` turns it off. The stage commands are the repo's code, so they
//    run only once the user has trusted them (lib/trust.mjs); until then the commit goes
//    through, and the user is told once per session.
//
// 3. The push hint: a `git push` from a branch whose findings cr-triage has ruled on (a
//    `.resolved` in references/CR reviews/ carries its name) goes through with one line for
//    Claude, naming the script that waits for CodeRabbit's next review. It reads local files
//    only. An agent gets none: it reports its push to the session that runs the rounds.
//
// The match reads the command the way a shell splits it: at ; & | ( ) and newlines outside
// quotes, with heredoc bodies and quoted text left out, after any VAR=value words and a
// `command`, `env`, `exec`, `nohup` or `time`, or a shell keyword (`if`, `then`, `{`, `!`…) in
// front. It finds `git commit` and `git -C <dir> commit` (git's other global options skipped), and
// not `git commit-tree`; a push the same way. Each is checked in the folder the command started in
// and, after a `cd`, `pushd` or `Set-Location` to a folder that exists, in that folder too, so
// `cd <worktree> && git commit` checks the worktree's files. A cd the hook can't follow (a `$VAR`,
// a Git Bash `/c/…` path on Windows) or one undone by `popd` or `( … )` never skips the gate; it may
// add a folder the commit didn't run in.
// shortcut: one inside `bash -c "…"`, `$(…)` or a git alias is not seen; parse those if one turns
// up in practice.
//
// Exit 2 blocks the call and shows stderr to Claude. Anything this hook can't read lets the
// call through: the gate guards Claude's commits, and the secrets guard is a separate hook.
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkoutTop, configFor, hookInput, noticeOnce } from "../lib/config.mjs";
import { underTriage } from "../lib/cr.mjs";
import { docsCheck } from "../lib/docs.mjs";
import { gateCommands, isTrusted, untrusted } from "../lib/trust.mjs";

// The gate's total time, under the 600-second ceiling hooks.json sets.
const BUDGET_MS = 570_000;
// zsh's (P) and (f) flags, alone or with others such as (@f), then the parameter they apply to: a
// `${(` in a Python or JavaScript string, such as `${(n).toFixed(2)}`, is not zsh and passes.
const ZSH = /\$\{\([^)]*[Pf][^)]*\)[A-Za-z_@*#"$]/;
const WRAPPERS = new Set(["command", "env", "exec", "nohup", "time", "{", "!", "if", "then", "else", "elif", "do", "while", "until"]);
const CD = new Set(["cd", "pushd", "chdir", "set-location", "sl"]);
// git's global options that take the next word as their value.
const GIT_VALUE = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix"]);

let input;
try {
  input = hookInput();
} catch {
  process.exit(0);
}
const { payload } = input;
const command = payload?.tool_input?.command;
if (typeof command !== "string") process.exit(0);
const powershell = payload?.tool_name === "PowerShell";

if (!powershell && ZSH.test(command)) {
  process.stderr.write(
    "Blocked: zsh's (P) and (f) expansion flags stall on Claude Code's safety check. " +
      'Test a variable with [ -n "$NAME" ], one name at a time.\n',
  );
  process.exit(2);
}

// The simple commands in a shell string, each as its words with quotes removed.
function simpleCommands(text) {
  // A heredoc body is data: keep the line that opens it, drop the body and its end line.
  const body = /((?<!<)<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\2[^\n]*)\n(?:[^\n]*\n)*?[ \t]*\3[ \t]*(?=\n|$)/g;
  const src = powershell ? text : text.replace(body, "$1").replace(/\\\r?\n/g, "");
  const escape = powershell ? "`" : "\\";
  const commands = [];
  let words = [];
  let word = null;
  let quote = null;
  const endWord = () => {
    if (word !== null) words.push(word);
    word = null;
  };
  const endCommand = () => {
    endWord();
    if (words.length) commands.push(words);
    words = [];
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === escape && quote === '"') word += src[++i] ?? "";
      else word += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      word ??= "";
    } else if (c === escape) word = (word ?? "") + (src[++i] ?? "");
    else if (/[;&|()\n`]/.test(c)) endCommand();
    else if (/\s/.test(c)) endWord();
    else if (c === "#" && word === null) {
      while (i + 1 < src.length && src[i + 1] !== "\n") i++; // a comment, to the line's end
    } else word = (word ?? "") + c;
  }
  endCommand();
  return commands;
}

// -> the folders each `git commit` and each `git push` in the command is checked in: the one the
// command started in, then the one a cd moved to.
function gitFolders(cwd) {
  const folders = { commit: [], push: [] };
  let moved = null; // the folder a cd earlier in the command went to, when it exists
  for (const words of simpleCommands(command)) {
    let i = 0;
    while (i < words.length && (/^[A-Za-z_]\w*=/.test(words[i]) || WRAPPERS.has(words[i]))) i++;
    if (CD.has((words[i] ?? "").toLowerCase())) {
      const to = words.slice(i + 1).find((w) => !w.startsWith("-") || w === "-");
      const dir = to === undefined || to === "~" ? homedir() : to.startsWith("~/") ? path.join(homedir(), to.slice(2)) : to === "-" || to.includes("$") ? null : path.resolve(moved ?? cwd, to);
      if (dir && existsSync(dir)) moved = dir;
      continue;
    }
    if (!/^git(?:\.exe)?$/i.test((words[i] ?? "").split(/[\\/]/).pop())) continue;
    const dirs = moved ? [cwd, moved] : [cwd];
    for (i++; i < words.length && words[i].startsWith("-"); i++) {
      if (words[i] === "-C") dirs.forEach((d, n) => (dirs[n] = path.resolve(d, words[i + 1] ?? "")));
      if (GIT_VALUE.has(words[i])) i++;
    }
    if (words[i] === "commit" || words[i] === "push") folders[words[i]].push(...dirs);
  }
  return folders;
}

// Runs one stage from the repo root. -> null when it passed, else its output.
function runStage(cmd, root, deadline) {
  const left = deadline - Date.now();
  if (left <= 0) return "did not run: the gate's time ran out";
  const run = spawnSync(cmd, { cwd: root, shell: true, encoding: "utf8", timeout: left, maxBuffer: 64 * 1024 * 1024 });
  if (run.error) return run.error.code === "ETIMEDOUT" ? "did not finish in the gate's time" : `did not run (${run.error.code})`;
  if (run.status === 0) return null;
  return `${run.stdout ?? ""}${run.stderr ?? ""}`.trim() || `exited ${run.status}`;
}

// The end of a stage's output, where a test runner or a compiler prints its summary.
const tail = (text) => text.split(/\r?\n/).slice(-15).join("\n").slice(-1500);

// The config for a folder git runs in: the session's repo or a linked worktree of it. Null for
// another repo, whose commits and pushes are its own, and for a missing folder, which git names.
function ours(folder) {
  try {
    const real = realpathSync.native(folder);
    const forDir = configFor(real, input);
    return forDir === input && checkoutTop(real) !== checkoutTop(input.root ?? "") ? null : forDir;
  } catch {
    return null;
  }
}

const folders = gitFolders(typeof payload.cwd === "string" ? payload.cwd : process.cwd());
const roots = new Set();
let noticed = Boolean(input.notice); // a hook prints one JSON object, and a notice is one
const deadline = Date.now() + BUDGET_MS; // one budget for every checkout this call checks
for (const folder of folders.commit) {
  const forDir = ours(folder);
  if (!forDir) continue;
  if (forDir.notice) {
    if (!noticed) noticeOnce(payload, forDir.notice); // a second notice in one run waits for the next call
    noticed = true;
  }
  const { root, config } = forDir;
  if (roots.has(root)) continue;
  roots.add(root);

  const commands = gateCommands(config);
  if (commands.length === 0) continue;
  if (!commands.every((c) => isTrusted(root, c))) {
    if (!noticed) noticeOnce(payload, untrusted("The commit gate (gate.stages in .claude/odyssey.json)", root));
    noticed = true;
    continue;
  }

  const failed = [];
  for (const { name, command: cmd } of config.gate.stages) {
    const out = runStage(cmd, root, deadline);
    if (out !== null) failed.push([name, out]);
  }
  const docs = docsCheck(root, config, homedir());
  const kitDocs = docs.errors ? docs.text.split("\n").filter((line) => /(?:^| )error: |^docs check: /.test(line)).join("\n") : null;
  const repoDocs = config.docs?.check ? runStage(config.docs.check, root, deadline) : null;
  if (kitDocs !== null || repoDocs !== null) failed.push(["docs", [kitDocs, repoDocs].filter(Boolean).join("\n")]);

  if (failed.length) {
    const report = failed.map(([name, out]) => `--- ${name} ---\n${tail(out)}`).join("\n");
    // No process.exit after this write: it could cut the report short in the pipe.
    process.stderr.write(
      `Commit blocked: the repo's gate failed ${failed.length} of ${config.gate.stages.length + 1} stages ` +
        `(${failed.map(([name]) => name).join(", ")}). Checked in ${root}. Fix them, then commit again.\n${report.slice(-8000)}\n`,
    );
    process.exitCode = 2;
    break;
  }
}

if (folders.push.length && process.exitCode !== 2 && !noticed && !payload.agent_id) {
  const root = ours(folders.push.at(-1))?.root; // after a cd, the folder it moved to
  const branch = () => spawnSync("git", ["branch", "--show-current"], { cwd: root, encoding: "utf8" }).stdout?.trim();
  const pr = root ? underTriage(root, branch) : null;
  if (pr) {
    const script = fileURLToPath(new URL("../scripts/odyssey.mjs", import.meta.url));
    const additionalContext =
      `PR #${pr} is under CodeRabbit triage. If the user asked to automate it, once this push lands start ` +
      `\`node "${script}" cr wait ${pr}\` with run_in_background and timeout 4800000; when it reports reviewed, start one background agent to triage that round, as /oncewright:cr-triage's automated loop says. ` +
      `Otherwise the next round is theirs to start, with /oncewright:cr-triage #${pr}.`;
    process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext } })}\n`);
  }
}
