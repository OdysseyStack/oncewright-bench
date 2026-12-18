// PreCompact: Claude Code uses a PreCompact hook's plain stdout as instructions for the compaction
// summary (hooks docs, "PreCompact"; cut at 10,000 characters since 2.1.314). This one asks the
// summary to keep what the next turns need to carry on, the same things a handoff keeps. It reads
// nothing, so it runs the same for /compact and an automatic compaction.
process.stdout.write(
  "When you summarize this conversation, keep: the plan or spec being followed, its current slice " +
    "or step, and the files it names; the files changed and those still to change; the branch, and " +
    "what is committed, uncommitted or pushed; each decision made and the reason given, with the " +
    "user's own rulings in their words; each open question, and anything the user was asked and " +
    "hasn't answered; the checks run and their results; and the exact next step.\n",
);
