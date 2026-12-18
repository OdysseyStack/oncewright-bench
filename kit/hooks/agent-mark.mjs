// PostToolUse hook: a helper agent (the Agent tool's; its calls carry `agent_id`, the main
// session's don't) past the wrap-up mark is told to checkpoint: commit locally, write a handoff
// file, stop and reply `CHECKPOINT <path>`, so the session that started it resumes the work in a
// fresh agent. Once at the mark, then again every 100k tokens (10% of the window) past it.
// Nothing is added at the agent's start: in a trial, an Opus agent acted on this note alone.
// The agent's transcript is <dir of transcript_path>/<session_id>/subagents/agent-<id>.jsonl,
// a layout Claude Code doesn't document; without it the hook says nothing.
import { closeSync, openSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { markOf } from "../scripts/statusline.mjs";
import { lastContext } from "./wrap-up-stop.mjs";

// shortcut: the window is taken as 1M tokens, so an agent on a 200k window compacts before it is
// told; read "model" from agent-<id>.meta.json beside the transcript if such agents become common.
const WINDOW = 1000000;
const STEP = WINDOW / 10;

export function decide(data, env) {
  const id = data.agent_id;
  if (!id || !/^[\w-]+$/.test(id) || !data.transcript_path || !data.session_id) return null;
  const file = path.join(path.dirname(data.transcript_path), path.basename(data.session_id), "subagents", `agent-${id}.jsonl`);
  const tokens = lastContext(file, true);
  const mark = (markOf(env, WINDOW) / 100) * WINDOW;
  if (!tokens || tokens < mark) return null;
  const step = Math.floor((tokens - mark) / STEP);
  // One empty file per note, made only if absent, as noticeOnce marks notices: "wx" never follows a
  // link or opens a pipe planted in a shared temp folder, and of two parallel calls the first speaks.
  try {
    closeSync(openSync(path.join(tmpdir(), `odyssey-agent-mark-${id}-${step}`), "wx"));
  } catch (err) {
    if (err.code === "EEXIST") return null; // told at this step already
    // Any other error (a temp folder it can't write) sends the note on every call past the mark:
    // repeated notes beat none.
  }
  const root = env.ODYSSEY_ROOT || env.CLAUDE_PROJECT_DIR || data.cwd;
  const handoff = path.join(root, "directives", "handoff", "agents", `agent-${id}.md`);
  const k = (n) => `${Math.round(n / 1000)}k`;
  return {
    hookSpecificOutput: {
      hookEventName: "PostToolUse",
      additionalContext:
        `Wrap-up mark (oncewright): your context is at ${k(tokens)} tokens, past the ${k(mark)} mark, where a ` +
        "longer context makes mistakes more likely. Checkpoint now, before any other tool call: commit what " +
        "you changed locally (no push; if the commit gate blocks it, leave it uncommitted and list the " +
        `changed files in the handoff file), write a handoff file at ${handoff} (what's done, what's next ` +
        "with file and line, decisions the code doesn't show), then stop and start your final reply with " +
        `\`CHECKPOINT ${handoff}\`. The session that started you resumes the work from that file.`,
    },
  };
}

try {
  const data = JSON.parse(readFileSync(0, "utf8"));
  const out = decide(data, process.env);
  if (out) process.stdout.write(`${JSON.stringify(out)}\n`);
} catch (err) {
  process.stderr.write(`agent-mark: ${err.message}\n`); // a broken hook never traps the session
}
