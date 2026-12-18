// SessionStart: tells Claude, before its first turn, what the files on disk say about the
// session it is starting. After a compaction, that a summary replaced the earlier turns
// (`/oncewright:what-next` reads it as a cue to write the handoff). On every start,
// resume, clear or compaction, whether the handoff holds a message, without reading it to
// Claude: the handoff is read only when the user runs /oncewright:handoff, and nothing it says
// reaches Claude from here. How many timers wait in timers.md, which the same command arms, so a
// session started without the launcher hears of them too. And, to the user alone, any copy
// setup made outside the plugin (the status bar, a mod, the launcher) that differs from this kit
// version's, as one does after `claude plugin update` until /oncewright:setup refreshes it.
//
// Each fact is one plain line for Claude, stated as a fact, in the JSON output's
// `additionalContext`. The waiting handoff and timers also go to the user, in
// `systemMessage`, since nothing this hook tells Claude reaches the screen; not after a
// compaction, where the line would repeat in the middle of the work. Nothing to say, nothing
// printed. Each fact fails open on its own: one that can't be read is left out, never worth a
// failed start.
import { readFileSync } from "node:fs";
import path from "node:path";
import { resolveConfig } from "../lib/config.mjs";
import { HANDOFF, TIMERS, slotState } from "../lib/handoff.mjs";
import { staleCopies } from "../lib/copies.mjs";

let source;
try {
  ({ source } = JSON.parse(readFileSync(0, "utf8")));
} catch {
  // No payload: only the handoff is reported.
}
let root = null;
try {
  ({ root } = resolveConfig());
} catch {
  // The start folder can't be read, such as a worktree removed: nothing on disk to report.
}
const held = (file) => root !== null && slotState(path.join(root, file)) === "held";

const handoff = held(HANDOFF);
let timers = 0;
try {
  if (root !== null) timers = (readFileSync(path.join(root, TIMERS), "utf8").match(/^## /gm) ?? []).length;
} catch {
  // No timers file.
}
const timerLine = timers > 1 ? `${timers} timers wait in ${TIMERS}; /oncewright:handoff arms them.` : `1 timer waits in ${TIMERS}; /oncewright:handoff arms it.`;
const lines = [];
if (source === "compact") lines.push("Odyssey: this session was compacted: a summary replaced its earlier turns.");
if (handoff) lines.push(`Odyssey: a handoff message is waiting in ${HANDOFF}; /oncewright:handoff reads it.`);
if (timers) lines.push(`Odyssey: ${timerLine}`);
const shown = [];
if (handoff) shown.push("a handoff message is waiting; run /oncewright:handoff to read it.");
if (timers) shown.push(timerLine);
let stale = [];
try {
  if (source !== "compact") stale = staleCopies();
} catch {
  // A copy that can't be read is doctor's to report.
}
if (stale.length === 1) shown.push(`${stale[0]} differs from this kit version's, so the old copy still runs; /oncewright:setup refreshes it.`);
if (stale.length > 1) shown.push(`${stale.slice(0, -1).join(", ")} and ${stale.at(-1)} differ from this kit version's, so the old copies still run; /oncewright:setup refreshes them.`);
const out = {};
if (lines.length) out.hookSpecificOutput = { hookEventName: "SessionStart", additionalContext: lines.join("\n") };
if (shown.length && source !== "compact") out.systemMessage = `Odyssey: ${shown.join(" ")}`;
if (Object.keys(out).length) process.stdout.write(`${JSON.stringify(out)}\n`);
