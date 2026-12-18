// The launcher (launch.mjs), its Stop hook (hooks/wrap-up-stop.mjs), the status bar's context tap,
// and `odyssey.mjs launcher`. A fake claude stands in for Claude Code: offline, and bounded in time.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HANDOFF, flagBase, launch } from "./launch.mjs";
import { tap } from "./statusline.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOOK = path.join(HERE, "..", "hooks", "wrap-up-stop.mjs");
const SCRIPT = path.join(HERE, "odyssey.mjs");
const COPIES = path.join(HERE, "..", "lib", "copies.mjs");
const WIN = process.platform === "win32";
delete process.env.CLAUDE_CONFIG_DIR; // the machine extras follow it; every test here sets its own HOME
const scratch = realpathSync.native(mkdtempSync(path.join(tmpdir(), "odyssey-launch-")));

after(() => {
  assert.ok(scratch.startsWith(realpathSync.native(tmpdir()) + path.sep), "scratch dir is under tmpdir");
  assert.ok(path.basename(scratch).startsWith("odyssey-launch-"), "scratch dir is ours");
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

let dirs = 0;
const fresh = (name) => {
  const dir = path.join(scratch, `${name}-${++dirs}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};

// Runs the Stop hook the way Claude Code does. -> its parsed output, or null when it printed nothing.
function stopHook(input, env) {
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify(input), env: { ...process.env, ...env }, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
}

test("the Stop hook does nothing outside a launched session, asks for wrap-up past the mark once, and hands a finished wrap-up to the launcher", () => {
  const base = path.join(fresh("flags"), "repo");
  const at = (pct, sid = "s1") => writeFileSync(`${base}.ctx`, `${sid} ${pct}\n`);
  const off = { ODYSSEY_LAUNCH: "", ODYSSEY_WRAPUP_PCT: "" };
  const on = { ODYSSEY_LAUNCH: base, ODYSSEY_WRAPUP_PCT: "" };
  at(90);
  assert.equal(stopHook({ session_id: "s1" }, off), null, "a session the launcher didn't start");
  const asked = stopHook({ session_id: "s1", stop_hook_active: false }, on);
  assert.equal(asked.decision, "block");
  assert.match(asked.reason, /90%, past the 35% wrap-up mark/);
  assert.match(asked.reason, /\/oncewright:wrap-up/);
  assert.match(asked.reason, /even if the task said not to change files/, "a task's limit doesn't cover the kit's own files");
  assert.ok(existsSync(asked.reason.match(/read (\S+SKILL\.md)/)[1]), "it names the wrap-up skill's file");
  assert.equal(stopHook({ session_id: "s1", stop_hook_active: true }, on), null, "never twice in a row");
  assert.equal(stopHook({ session_id: "s2" }, on), null, "another session's percent");
  at(34);
  assert.equal(stopHook({ session_id: "s1" }, on), null, "under the mark");
  assert.match(stopHook({ session_id: "s1" }, { ...on, ODYSSEY_WRAPUP_PCT: "30" }).reason, /34%, past the 30% wrap-up mark/, "the mark the user set");
  rmSync(`${base}.ctx`);
  assert.equal(stopHook({ session_id: "s1" }, on), null, "no status bar: no mark");
  writeFileSync(`${base}.quit`, "");
  assert.equal(stopHook({ session_id: "s1", stop_hook_active: true }, on), null);
  assert.ok(existsSync(`${base}.restart`) && !existsSync(`${base}.quit`), "the quit flag becomes the restart flag");
});

test("the Stop hook still asks for wrap-up when its path runs through a symlink, as /tmp does on macOS", () => {
  const link = path.join(fresh("link"), "plugin");
  symlinkSync(path.join(HERE, ".."), link, "junction");
  const base = path.join(fresh("flags"), "repo");
  writeFileSync(`${base}.ctx`, "s1 90\n");
  const r = spawnSync(process.execPath, [path.join(link, "hooks", "wrap-up-stop.mjs")], {
    input: JSON.stringify({ session_id: "s1" }),
    env: { ...process.env, ODYSSEY_LAUNCH: base, ODYSSEY_WRAPUP_PCT: "" },
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout || "{}").decision, "block");
});

test("the Stop hook counts the transcript's last request against the window the bar left, since the bar redraws only after the stop", () => {
  const dir = fresh("flags");
  const base = path.join(dir, "repo");
  const transcript = path.join(dir, "s1.jsonl");
  const on = { ODYSSEY_LAUNCH: base, ODYSSEY_WRAPUP_PCT: "" };
  const stop = { session_id: "s1", transcript_path: transcript };
  // Input, cache writes and cache reads, as the bar counts the context; output never.
  const reply = (input) => JSON.stringify({ type: "assistant", message: { usage: { input_tokens: input, cache_creation_input_tokens: 1000, cache_read_input_tokens: 2000, output_tokens: 90000 } } });
  const lines = (...rows) => writeFileSync(transcript, `${rows.join("\n")}\n`);
  // The live case: the bar still said 9% at the stop, and the turn's last request held 84,559 tokens.
  writeFileSync(`${base}.ctx`, "s1 9 200000\n");
  lines(reply(150000), reply(81559), '{"type":"user","message":{"content":"cut sh');
  assert.match(stopHook(stop, on)?.reason ?? "", /Context is at 42%, past the 35% wrap-up mark/, "the last request, not the largest; a line cut short is skipped");
  lines(reply(81559), JSON.stringify({ type: "system", subtype: "compact_boundary" }));
  assert.equal(stopHook(stop, on), null, "nothing since the context was compacted: the bar's 9%");
  lines(reply(100000), "x".repeat(300 * 1024));
  assert.equal(stopHook(stop, on), null, "only the transcript's tail is read");
  lines(reply(81559));
  assert.equal(stopHook({ ...stop, transcript_path: path.join(dir, "none.jsonl") }, on), null, "no transcript: the bar's 9%");
  writeFileSync(`${base}.ctx`, "s1 9\n");
  assert.equal(stopHook(stop, on), null, "an older bar left no window size: the bar's 9%");
  writeFileSync(`${base}.ctx`, "s1 50 200000\n");
  assert.match(stopHook(stop, on).reason, /Context is at 50%/, "the larger of the two");
});

test("the Stop hook's mark never passes 300k tokens of the window the bar left, whatever ODYSSEY_WRAPUP_PCT says", () => {
  const base = path.join(fresh("flags"), "repo");
  const on = { ODYSSEY_LAUNCH: base, ODYSSEY_WRAPUP_PCT: "50" };
  writeFileSync(`${base}.ctx`, "s1 31 1000000\n");
  assert.match(stopHook({ session_id: "s1" }, on)?.reason ?? "", /31%, past the 30% wrap-up mark/);
  writeFileSync(`${base}.ctx`, "s1 31\n");
  assert.equal(stopHook({ session_id: "s1" }, on), null, "no window size: the percent alone");
});

test("the bar and the Stop hook measure context against the full window, not the smaller auto-compact window used_percentage counts against since Claude Code 2.1.336", () => {
  const base = path.join(fresh("flags"), "repo");
  const on = { ODYSSEY_LAUNCH: base, ODYSSEY_WRAPUP_PCT: "" };
  // As real claude 2.1.346 sent it with CLAUDE_CODE_AUTO_COMPACT_WINDOW=400k: 100,010 tokens of a 1M window, said as 25%.
  const window = (tokens) => ({ context_window_size: 1000000, total_input_tokens: tokens, used_percentage: Math.round(tokens / 4000), current_usage: { input_tokens: 10, output_tokens: 600, cache_creation_input_tokens: 50000, cache_read_input_tokens: tokens - 50010 } });
  tap({ session_id: "s1", context_window: window(100010) }, on);
  assert.equal(readFileSync(`${base}.ctx`, "utf8"), "s1 10 1000000\n");
  assert.equal(stopHook({ session_id: "s1" }, on), null, "100k tokens is 10% of 1M, under the 30% mark");
  tap({ session_id: "s1", context_window: window(299990) }, on);
  assert.equal(stopHook({ session_id: "s1" }, on), null, "under 300k tokens");
  tap({ session_id: "s1", context_window: window(300010) }, on);
  assert.match(stopHook({ session_id: "s1" }, on)?.reason ?? "", /Context is at 30%, past the 30% wrap-up mark/, "at 300k tokens");
  tap({ session_id: "s1", context_window: { context_window_size: 1000000, total_input_tokens: 100010, used_percentage: 25 } }, on);
  assert.equal(readFileSync(`${base}.ctx`, "utf8"), "s1 10 1000000\n", "no current_usage: total_input_tokens, the last request's input too");
  tap({ session_id: "s1", context_window: { context_window_size: 1000000, used_percentage: 25 } }, on);
  assert.equal(readFileSync(`${base}.ctx`, "utf8"), "s1 25 1000000\n", "neither: used_percentage");
});

test("the Stop hook holds the relaunch while a background agent, workflow, teammate or shell task runs, and says so, but not for an MCP server's monitor", () => {
  const base = path.join(fresh("flags"), "repo");
  const on = { ODYSSEY_LAUNCH: base, ODYSSEY_WRAPUP_PCT: "" };
  writeFileSync(`${base}.ctx`, "s1 90\n");
  writeFileSync(`${base}.quit`, "");
  const agent = { id: "a1", type: "subagent", status: "running", description: "run the benchmark" };
  const mcp = { id: "m1", type: "monitor", status: "running", server: "github", tool: "watch" };
  const held = stopHook({ session_id: "s1", background_tasks: [agent, mcp] }, on);
  assert.match(held.systemMessage, /once 1 background task\(s\) finish: run the benchmark/);
  assert.ok(existsSync(`${base}.quit`) && !existsSync(`${base}.restart`), "the relaunch waits");
  assert.equal(held.decision, undefined, "no second wrap-up pass while it waits");
  assert.equal(stopHook({ session_id: "s1", background_tasks: [mcp] }, on), null, "an MCP server's monitor doesn't hold it");
  assert.ok(existsSync(`${base}.restart`) && !existsSync(`${base}.quit`), "the last agent reported: the relaunch goes");
});

test("the Stop hook holds the relaunch while a Monitor's script runs, listed as monitor since Claude Code 2.1.329 and as shell before", () => {
  const base = path.join(fresh("flags"), "repo");
  const on = { ODYSSEY_LAUNCH: base, ODYSSEY_WRAPUP_PCT: "" };
  writeFileSync(`${base}.quit`, "");
  for (const type of ["monitor", "shell"]) {
    const held = stopHook({ session_id: "s1", background_tasks: [{ id: "w1", type, status: "running", description: "watch the deploy" }] }, on);
    assert.match(held?.systemMessage ?? "", /once 1 background task\(s\) finish: watch the deploy/, type);
    assert.ok(existsSync(`${base}.quit`) && !existsSync(`${base}.restart`), `${type}: the relaunch waits`);
  }
  stopHook({ session_id: "s1", background_tasks: [] }, on);
  assert.ok(existsSync(`${base}.restart`), "the script ended: the relaunch goes");
});

test("the Stop hook doesn't hold the relaunch for Claude Code's own watch on an artifact, whatever type it is listed as, but still does for work beside it", () => {
  const base = path.join(fresh("flags"), "repo");
  const on = { ODYSSEY_LAUNCH: base, ODYSSEY_WRAPUP_PCT: "" };
  const script = { id: "m1", type: "monitor", status: "running", description: "watch the deploy", command: "tail -f deploy.log" };
  for (const type of ["monitor", "shell"]) {
    const watch = { id: "w1", type, status: "running", description: "live updates for artifact https://claude.ai/artifact/AbCdEfGhIjKlMnOpQrStUv (auto-watched)" };
    writeFileSync(`${base}.quit`, "");
    const held = stopHook({ session_id: "s1", background_tasks: [watch, script] }, on);
    assert.match(held?.systemMessage ?? "", /once 1 background task\(s\) finish: watch the deploy\./, `${type}: only the script is named`);
    assert.equal(stopHook({ session_id: "s1", background_tasks: [watch] }, on), null, `${type}: the watch alone doesn't hold it`);
    assert.ok(existsSync(`${base}.restart`) && !existsSync(`${base}.quit`), `${type}: the script ended: the relaunch goes`);
    rmSync(`${base}.restart`);
  }
});

test("the Stop hook drops a quit flag older than 15 minutes that no stop held, so an interrupted wrap-up can't end a later session", () => {
  const base = path.join(fresh("flags"), "repo");
  const on = { ODYSSEY_LAUNCH: base, ODYSSEY_WRAPUP_PCT: "" };
  const hoursAgo = new Date(Date.now() - 6 * 3600e3);
  writeFileSync(`${base}.ctx`, "s1 15\n");
  writeFileSync(`${base}.quit`, "");
  utimesSync(`${base}.quit`, hoursAgo, hoursAgo);
  assert.equal(stopHook({ session_id: "s1" }, on), null);
  assert.ok(!existsSync(`${base}.quit`) && !existsSync(`${base}.restart`), "stale: deleted, no relaunch");
  writeFileSync(`${base}.quit`, "");
  stopHook({ session_id: "s1", background_tasks: [{ id: "a1", type: "subagent", status: "running" }] }, on);
  utimesSync(`${base}.quit`, hoursAgo, hoursAgo);
  stopHook({ session_id: "s1", background_tasks: [] }, on);
  assert.ok(existsSync(`${base}.restart`), "a flag a stop held waits for its agents however long they run");
});

test("the status bar leaves the context percent only in a launched session", () => {
  const base = path.join(fresh("tap"), "repo");
  const data = { session_id: "s1", context_window: { used_percentage: 42 } };
  tap(data, {});
  assert.ok(!existsSync(`${base}.ctx`));
  tap(data, { ODYSSEY_LAUNCH: base });
  assert.equal(readFileSync(`${base}.ctx`, "utf8"), "s1 42\n");
  tap({ session_id: "s1" }, { ODYSSEY_LAUNCH: `${base}-none` });
  assert.ok(!existsSync(`${base}-none.ctx`), "no percent yet, no file");
});

// A stub claude whose script is `body`, with `log` (a file in its folder) and `wrapUp()` (wrap-up's
// last step, then the real Stop hook) in scope.
function stubClaude(body) {
  const dir = fresh("bin");
  const log = path.join(dir, "prompts.log");
  writeFileSync(
    path.join(dir, "fake-claude.mjs"),
    `import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
const log = ${JSON.stringify(log)};
const wrapUp = () => {
  writeFileSync(process.env.ODYSSEY_LAUNCH + ".quit", "");
  spawnSync(process.execPath, [${JSON.stringify(HOOK)}], { input: JSON.stringify({ session_id: "s1" }), stdio: ["pipe", "ignore", "inherit"] });
};
${body}
`,
  );
  const bin = path.join(dir, WIN ? "claude.cmd" : "claude");
  writeFileSync(
    bin,
    WIN
      ? `@"${process.execPath}" "%~dp0fake-claude.mjs" %*\r\n`
      : `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/fake-claude.mjs" "$@"\n`,
    { mode: 0o755 },
  );
  return { bin, log };
}

// A fake claude: logs its prompt; the first session runs wrap-up's last step and the real Stop
// hook, then waits to be ended; the next one exits with 3. It never runs past 5 seconds.
const fakeClaude = () =>
  stubClaude(`const first = !existsSync(log);
appendFileSync(log, process.argv.at(-1) + "\\n");
if (!first) process.exit(3);
wrapUp();
setTimeout(() => process.exit(9), 5000);`);

test("the launcher starts the next session with the handoff after wrap-up, and stops when a session ends without it", async () => {
  const { bin, log } = fakeClaude();
  const root = fresh("repo");
  const home = fresh("home");
  const lines = [];
  const { code, runs } = await launch({ root, prompt: "start here", claude: bin, home, pollMs: 20, graceMs: 50, log: (l) => lines.push(l) });
  assert.deepEqual(readFileSync(log, "utf8").trim().split(/\r?\n/), ["start here", HANDOFF]);
  assert.equal(runs, 2);
  assert.equal(code, 3, "the last session's exit code");
  assert.deepEqual(lines, [`Wrap-up finished: starting the next session with ${HANDOFF}.`]);
  assert.ok(flagBase(root, home).startsWith(path.join(home, ".claude", "odyssey-launch") + path.sep));
  assert.deepEqual(readdirSync(path.join(home, ".claude", "odyssey-launch")), [], "no flag left behind");
});

test("the launcher stops after three sessions in a row that each wrapped up within 5 minutes of starting, and says why", async () => {
  // Every session wraps up at once, as one that starts past the mark would; the fifth exits, so
  // a launcher without the limit still ends.
  const { bin, log } = stubClaude(`appendFileSync(log, "start\\n");
if (readFileSync(log, "utf8").split("\\n").length > 5) process.exit(5);
wrapUp();
setTimeout(() => process.exit(9), 5000);`);
  const lines = [];
  const { runs } = await launch({ root: fresh("repo"), claude: bin, home: fresh("home"), env: { ...process.env, ODYSSEY_WRAPUP_PCT: "35" }, pollMs: 20, graceMs: 50, log: (l) => lines.push(l) });
  assert.equal(runs, 3);
  assert.equal(readFileSync(log, "utf8").trim().split("\n").length, 3, "no fourth session");
  assert.match(lines.at(-1), /3 sessions in a row wrapped up within 5 minutes of starting/);
  assert.match(lines.at(-1), /35%/, "it names the mark");
  const wide = stubClaude(`appendFileSync(log, "start\\n");
if (readFileSync(log, "utf8").split("\\n").length > 5) process.exit(5);
writeFileSync(process.env.ODYSSEY_LAUNCH + ".ctx", "s1 90 1000000\\n");
wrapUp();
setTimeout(() => process.exit(9), 5000);`);
  const said = [];
  await launch({ root: fresh("repo"), claude: wide.bin, home: fresh("home"), env: { ...process.env, ODYSSEY_WRAPUP_PCT: "35" }, pollMs: 20, graceMs: 50, log: (l) => said.push(l) });
  assert.match(said.at(-1), /past the 30% wrap-up mark/, "on a 1M-token window, the mark stops at 300k tokens");
});

test("the launcher refuses claude's own flags, which later sessions would start without, and names the settings that cover every session", () => {
  const { bin, log } = stubClaude(`appendFileSync(log, process.argv.slice(2).join("|") + "\\n");`);
  const home = fresh("home");
  const env = { ...process.env, HOME: home, USERPROFILE: home, PATH: `${path.dirname(bin)}${path.delimiter}${process.env.PATH}` };
  const r = spawnSync(process.execPath, [path.join(HERE, "launch.mjs"), "--model", "opus", "fix the test"], { cwd: fresh("repo"), env, encoding: "utf8" });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /`--model` is claude's own flag/);
  assert.match(r.stderr, /permissions\.defaultMode/);
  assert.ok(!existsSync(log), "claude never started");
});

test("the launcher refuses a flag anywhere on the line, not only first, and passes a quoted prompt that holds one", () => {
  const { bin, log } = stubClaude(`appendFileSync(log, JSON.stringify(process.argv.slice(2)) + "\\n");`);
  const home = fresh("home");
  const env = { ...process.env, HOME: home, USERPROFILE: home, PATH: `${path.dirname(bin)}${path.delimiter}${process.env.PATH}` };
  const run = (...args) => spawnSync(process.execPath, [path.join(HERE, "launch.mjs"), ...args], { cwd: fresh("repo"), env, encoding: "utf8", timeout: 20000 });
  const late = run("fix", "--model", "x");
  assert.equal(late.status, 2, late.stderr);
  assert.match(late.stderr, /`--model` is claude's own flag/);
  assert.ok(!existsSync(log), "claude never started");
  const quoted = run("use --force here");
  assert.equal(quoted.status, 0, quoted.stderr);
  const [flag, name, ...prompt] = JSON.parse(readFileSync(log, "utf8"));
  assert.deepEqual([flag, prompt], ["--name", ["use --force here"]], "one prompt, flag and all");
  assert.match(name, /^repo-\d+$/, "the session is named for its folder");
});

test("the first session opens with the handoff only when a message or a timer waits, and plain otherwise", async () => {
  const { bin, log } = stubClaude(`appendFileSync(log, JSON.stringify(process.argv.slice(4)) + "\\n");`); // after --name <repo>
  const root = fresh("repo");
  const slot = path.join(root, "directives", "handoff");
  const opts = { root, claude: bin, home: fresh("home"), pollMs: 20, graceMs: 50 };
  await launch(opts);
  mkdirSync(slot, { recursive: true });
  writeFileSync(path.join(slot, "current.md"), "<!-- Empty: the closing session writes here. -->\n");
  writeFileSync(path.join(slot, "timers.md"), "");
  await launch(opts);
  writeFileSync(path.join(slot, "timers.md"), "## t1 · `0 9 21 11 *`\nCheck the deploy.\n");
  await launch(opts);
  writeFileSync(path.join(slot, "timers.md"), "");
  writeFileSync(path.join(slot, "current.md"), "<!-- Empty: the closing session writes here. -->\nFirst: fix the login bug.\n");
  await launch(opts);
  assert.deepEqual(readFileSync(log, "utf8").trim().split(/\r?\n/), ["[]", "[]", `["${HANDOFF}"]`, `["${HANDOFF}"]`]);
});

test("after wrap-up the launcher gives the session's other Stop hooks 10 seconds before it ends the session", async () => {
  // The first session's own Stop hooks take 4 seconds after wrap-up's flag is handed over.
  const { bin, log } = stubClaude(`const first = !existsSync(log);
appendFileSync(log, "start\\n");
if (!first) process.exit(3);
process.on("SIGTERM", () => { appendFileSync(log, "cut off\\n"); process.exit(0); });
wrapUp();
setTimeout(() => { appendFileSync(log, "hooks done\\n"); process.exit(0); }, 4000);`);
  await launch({ root: fresh("repo"), prompt: "go", claude: bin, home: fresh("home"), pollMs: 20, log: () => {} });
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), ["start", "hooks done", "start"]);
});

test("two launchers in one repo keep their own flags: one session's wrap-up leaves the other at work", async () => {
  const root = fresh("repo");
  const home = fresh("home");
  const busy = stubClaude(`setTimeout(() => process.exit(4), 1500);`);
  const opts = { root, home, pollMs: 20, graceMs: 50, log: () => {} };
  const [a, b] = await Promise.all([
    launch({ ...opts, prompt: "A", claude: fakeClaude().bin, id: 1 }),
    launch({ ...opts, prompt: "B", claude: busy.bin, id: 2 }),
  ]);
  assert.deepEqual([a.runs, a.code], [2, 3], "A wrapped up and went on");
  assert.deepEqual([b.runs, b.code], [1, 4], "B finished its own work");
  assert.deepEqual(readdirSync(path.join(home, ".claude", "odyssey-launch")), [], "each removed its own files");
});

test("launcher install writes a command that opens this repo, refuses a taken name, and status and remove know it", () => {
  const home = fresh("home");
  const root = fresh("proj");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const bin = path.join(home, ".local", "bin");
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/sh", PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, "launcher", ...args], { cwd: root, env, encoding: "utf8" });
  const real = realpathSync.native(root);

  assert.match(run("status").stdout, /^Launcher: none for this repo; `[a-z][a-z0-9-]*` is free for one\.\n$/);
  const added = run("install", "zq-launch");
  assert.equal(added.status, 0, added.stderr);
  assert.match(added.stdout, /Launcher: added `zq-launch`/);
  const file = path.join(bin, WIN ? "zq-launch.cmd" : "zq-launch");
  const text = readFileSync(file, "utf8");
  assert.ok(text.includes(`odyssey-launcher: ${real}`), text);
  if (!WIN) assert.ok(statSync(file).mode & 0o100, "executable");
  assert.ok(readFileSync(path.join(home, ".claude", "odyssey-launch.mjs")).equals(readFileSync(path.join(HERE, "launch.mjs"))));
  assert.equal(run("status").stdout, "Launcher: `zq-launch`, up to date.\n");
  writeFileSync(path.join(home, ".claude", "odyssey-launch.mjs"), "// an older launcher\n");
  assert.equal(run("status").stdout, "Launcher: `zq-launch`, needs a refresh: its script differs from this kit version's.\n");
  const report = spawnSync(process.execPath, [SCRIPT, "status"], { cwd: root, env, encoding: "utf8" }).stdout;
  assert.match(report, /^Launcher: `zq-launch` opens this repo, and starts the next session after each wrap-up\.$/m);
  assert.match(run("install", "zq-launch").stdout, /was already this repo's/);

  const taken = run("install", "node");
  assert.notEqual(taken.status, 0);
  assert.match(taken.stderr, /`node` is already a command here/);
  writeFileSync(path.join(bin, WIN ? "zq-other.cmd" : "zq-other"), "someone else's\n");
  assert.match(run("install", "zq-other").stderr, /already exists; pick another name/);
  assert.match(run("remove", "zq-other").stderr, /isn't this repo's launcher/);
  assert.match(run("install", "Bad Name").stderr, /lowercase letters, digits and dashes/);

  assert.match(run("remove", "zq-launch").stdout, /Launcher: removed `zq-launch`/);
  assert.ok(!existsSync(file));
  assert.match(run("status").stdout, /^Launcher: none for this repo; /);
});

test("launcher status proposes a free name for a repo with none: its folder's initials, else the folder's name, else the initials and a digit", () => {
  const home = fresh("home");
  const bin = path.join(home, ".local", "bin");
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/sh", PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const repo = (name) => {
    const root = path.join(fresh("repos"), name);
    mkdirSync(root);
    spawnSync("git", ["init", "-q"], { cwd: root });
    return root;
  };
  const run = (root, ...args) => spawnSync(process.execPath, [SCRIPT, "launcher", ...args], { cwd: root, env, encoding: "utf8" });
  const free = (root) => run(root, "status").stdout.match(/^Launcher: none for this repo; `(.+)` is free for one\.\n$/)?.[1];
  const shop = repo("zq-shop");
  const slow = repo("zq-slow");
  assert.equal(free(shop), "zs");
  assert.equal(run(shop, "install", "zs").status, 0);
  assert.equal(free(slow), "zq-slow", "another repo's launcher has the initials");
  writeFileSync(path.join(bin, WIN ? "zq-slow.cmd" : "zq-slow"), "someone else's\n");
  assert.equal(free(slow), "zs2", "a file in ~/.local/bin has the folder's name");
  assert.equal(free(repo("n-o-d-e")), "n-o-d-e", "the shell knows `node`");
});

test("launcher install decides a name is taken from the shell's answer, not from what a startup file prints", () => {
  if (WIN) return; // a POSIX shell feature; CI counts a skipped test as a failure
  const home = fresh("home");
  const root = fresh("proj");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const banner = path.join(home, "shrc");
  writeFileSync(banner, 'echo "Restored session: ready"\n');
  const bin = path.join(home, ".local", "bin");
  const env = { ...process.env, HOME: home, SHELL: "/bin/sh", ENV: banner, PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, "launcher", ...args], { cwd: root, env, encoding: "utf8" });
  const added = run("install", "zq-banner");
  assert.equal(added.status, 0, added.stderr);
  assert.match(run("install", "node").stderr, /`node` is already a command here \(\//, "a real command is still refused, by its path");
});

test("launcher install's probe has no $( ), which fish before 3.4 can't parse, so a taken name is still refused there", () => {
  if (WIN) return; // a POSIX shell feature; CI counts a skipped test as a failure
  const home = fresh("home");
  const root = fresh("proj");
  spawnSync("git", ["init", "-q"], { cwd: root });
  // Stands in for fish 3.3: a command line holding $( fails to parse and prints nothing.
  const shell = path.join(home, "oldfish");
  writeFileSync(shell, `#!/bin/sh\ncase "$2" in *'$('*) echo "fish: \\$(...) is not supported" >&2; exit 127;; esac\nexec /bin/sh -c "$2"\n`, { mode: 0o755 });
  const env = { ...process.env, HOME: home, SHELL: shell, PATH: `${path.join(home, ".local", "bin")}${path.delimiter}${process.env.PATH}` };
  const taken = spawnSync(process.execPath, [SCRIPT, "launcher", "install", "node"], { cwd: root, env, encoding: "utf8" });
  assert.notEqual(taken.status, 0, taken.stdout);
  assert.match(taken.stderr, /`node` is already a command here \(\//);
});

test("the bar, its settings and the launcher's copy go to CLAUDE_CONFIG_DIR when it is set, and the command names the copy", () => {
  const home = fresh("home");
  const config = path.join(home, "work-account");
  const root = fresh("proj");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const env = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: config, SHELL: "/bin/sh" };
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, env, encoding: "utf8" });
  assert.equal(run("bar", "install").status, 0);
  assert.ok(JSON.parse(readFileSync(path.join(config, "settings.json"), "utf8")).statusLine.command.includes("work-account"));
  assert.ok(existsSync(path.join(config, "odyssey-statusline.mjs")));
  const added = run("launcher", "install", "zq-config");
  assert.equal(added.status, 0, added.stderr);
  assert.ok(existsSync(path.join(config, "odyssey-launch.mjs")));
  if (!WIN) assert.match(readFileSync(path.join(home, ".local", "bin", "zq-config"), "utf8"), /exec node '.+work-account\/odyssey-launch\.mjs'/);
  assert.ok(!existsSync(path.join(home, ".claude", "settings.json")), "nothing in ~/.claude");
});

test("when ~/.local/bin isn't on the PATH, launcher install prints the line that adds it for the user's shell", () => {
  if (WIN) return; // a POSIX shell feature; CI counts a skipped test as a failure
  const home = fresh("home");
  const root = fresh("proj");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const env = { ...process.env, HOME: home, SHELL: "/bin/bash" };
  const out = spawnSync(process.execPath, [SCRIPT, "launcher", "install", "zq-path"], { cwd: root, env, encoding: "utf8" }).stdout;
  const rc = process.platform === "darwin" ? "~/.bash_profile" : "~/.bashrc";
  assert.ok(out.includes(`  echo 'export PATH="$HOME/.local/bin:$PATH"' >> ${rc}\n`), out);
  assert.ok(out.includes(`Until then, run ${path.join(home, ".local", "bin", "zq-path")}.`), out);
});

test("a launcher in deny mode starts every session with --settings naming a file that turns deny-instead-of-prompting on, and every session gets the repo's top", async () => {
  const logged = `appendFileSync(log, JSON.stringify({ argv: process.argv.slice(2), root: process.env.ODYSSEY_ROOT }) + "\\n");`;
  const { bin, log } = stubClaude(`const first = !existsSync(log);
${logged}
if (!first) process.exit(3);
wrapUp();
setTimeout(() => process.exit(9), 5000);`);
  const root = fresh("my repo"); // a name Windows' quoting must keep whole
  const home = fresh("home");
  await launch({ root, prompt: "start here", claude: bin, home, env: { ...process.env, ODYSSEY_DENY: "1" }, pollMs: 20, graceMs: 50, log: () => {} });
  const file = path.join(home, ".claude", "odyssey-launch", "deny-settings.json");
  const runs = readFileSync(log, "utf8").trim().split(/\r?\n/).map((line) => JSON.parse(line));
  const name = ["--name", path.basename(root)];
  assert.deepEqual(runs.map((r) => r.argv), [[...name, "--settings", file, "start here"], [...name, "--settings", file, HANDOFF]], "the session after a wrap-up too, each named for its repo");
  assert.deepEqual(runs.map((r) => r.root), [root, root]);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { permissions: { denyInsteadOfPrompting: true } });

  const plain = stubClaude(`${logged}\nprocess.exit(0);`);
  const env = { ...process.env };
  delete env.ODYSSEY_DENY;
  await launch({ root, prompt: "go", claude: plain.bin, home: fresh("home"), env, pollMs: 20, graceMs: 50, log: () => {} });
  assert.deepEqual(JSON.parse(readFileSync(plain.log, "utf8")), { argv: [...name, "go"], root }, "no deny mode: only the name, and the repo's top all the same");
});

test("wrap-up's handoff path follows ODYSSEY_ROOT, so a launched session that moved into a worktree writes where the launcher reads", async () => {
  if (WIN) return; // a POSIX shell feature; CI counts a skipped test as a failure
  const wrap = readFileSync(path.join(HERE, "..", "skills", "wrap-up", "SKILL.md"), "utf8");
  const slot = wrap.match(/`(\$\{ODYSSEY_ROOT:-\.\}.directives.handoff.current\.md)`/)?.[1];
  assert.ok(slot, "wrap-up names the handoff by ODYSSEY_ROOT");
  const root = fresh("repo");
  const tree = fresh("worktree");
  mkdirSync(path.join(root, "directives", "handoff"), { recursive: true });
  const wrote = spawnSync("sh", ["-c", `printf 'carry on with the cart\\n' > ${slot}`], { cwd: tree, env: { ...process.env, ODYSSEY_ROOT: root }, encoding: "utf8" });
  assert.equal(wrote.status, 0, wrote.stderr);
  assert.ok(!existsSync(path.join(tree, "directives")), "nothing lands in the worktree");
  const { bin, log } = stubClaude(`appendFileSync(log, process.argv.at(-1) + "\\n");\nprocess.exit(0);`);
  await launch({ root, claude: bin, home: fresh("home"), pollMs: 20, graceMs: 50, log: () => {} });
  assert.equal(readFileSync(log, "utf8").trim(), HANDOFF, "the launcher finds the message");
});

test("launcher install --deny records deny mode in the command, status shows it, and a reinstall without the flag keeps it", () => {
  const home = fresh("home");
  const root = fresh("proj");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const bin = path.join(home, ".local", "bin");
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/sh", PATH: `${bin}${path.delimiter}${process.env.PATH}` };
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, "launcher", ...args], { cwd: root, env, encoding: "utf8" });
  const file = path.join(bin, WIN ? "zq-deny.cmd" : "zq-deny");
  const added = run("install", "zq-deny", "--deny");
  assert.equal(added.status, 0, added.stderr);
  assert.match(added.stdout, /deny mode/i);
  assert.match(readFileSync(file, "utf8"), WIN ? /^setlocal\r\nset ODYSSEY_DENY=1\r$/m : /^export ODYSSEY_DENY=1$/m);
  if (!WIN) assert.equal(spawnSync("sh", ["-n", file]).status, 0, "the command still parses");
  assert.equal(run("status").stdout, "Launcher: `zq-deny` (deny mode), up to date.\n");
  assert.equal(run("install", "zq-deny").status, 0);
  assert.match(readFileSync(file, "utf8"), /ODYSSEY_DENY=1/, "setup's refresh keeps the choice");
  assert.equal(run("remove", "zq-deny").status, 0);
  assert.equal(run("install", "zq-deny").status, 0);
  assert.doesNotMatch(readFileSync(file, "utf8"), /ODYSSEY_DENY/, "made without the flag: no deny line");
  assert.equal(run("status").stdout, "Launcher: `zq-deny`, up to date.\n");
});

test("the launcher's copy counts as stale only when a kit launcher exists, and launcher refresh replaces it from a repo with none", () => {
  const home = fresh("home");
  const root = fresh("proj");
  spawnSync("git", ["init", "-q"], { cwd: root });
  const env = { ...process.env, HOME: home, USERPROFILE: home, SHELL: "/bin/sh" };
  const copy = path.join(home, ".claude", "odyssey-launch.mjs");
  mkdirSync(path.dirname(copy), { recursive: true });
  writeFileSync(copy, "// an older launcher\n");
  const stale = () => {
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", `import { staleCopies } from ${JSON.stringify(pathToFileURL(COPIES).href)}; console.log(JSON.stringify(staleCopies()));`], { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, "launcher", ...args], { cwd: root, env, encoding: "utf8" });
  assert.deepEqual(stale(), [], "no kit launcher on this machine: no notice");
  assert.match(run("refresh").stdout, /^Launcher: none on this machine/);
  assert.equal(readFileSync(copy, "utf8"), "// an older launcher\n", "and refresh changes nothing");
  const bin = path.join(home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  const other = fresh("other");
  writeFileSync(path.join(bin, WIN ? "zq-other.cmd" : "zq-other"), WIN ? `@echo off\r\nrem odyssey-launcher: ${other}\r\n` : `#!/bin/sh\n# odyssey-launcher: ${other}\n`);
  writeFileSync(path.join(bin, "zq-unrelated"), "#!/bin/sh\necho someone else's\n");
  assert.deepEqual(stale(), [copy], "another repo's launcher runs the old copy");
  assert.match(run("status").stdout, /`launcher refresh`/, "a repo with no launcher still names the refresh");
  const done = run("refresh");
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stdout, /^Launcher: replaced /);
  assert.ok(readFileSync(copy).equals(readFileSync(path.join(HERE, "launch.mjs"))));
  assert.deepEqual(stale(), []);
  assert.match(run("refresh").stdout, /up to date/);
});
