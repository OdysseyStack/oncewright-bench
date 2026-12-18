// Checks for lib/cr.mjs: each report CodeRabbit leaves on a pull request's head maps to one state,
// the wait ends when it should and not before, and the round facts come from the findings files.
//
// The report wordings are CodeRabbit's own, recorded from real pull requests in September to
// December 2026 and its status-check docs; the repo, branch and ids are made up. Offline: `gh` is
// never run, and the waits run on a clock the tests move.
//
// Run: node --test lib/cr.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { decide, roundFacts, say, underTriage, waitFor } from "./cr.mjs";

const scratch = realpathSync.native(mkdtempSync(path.join(tmpdir(), "odyssey-cr-")));
after(() => {
  assert.ok(scratch.startsWith(realpathSync.native(tmpdir()) + path.sep), "scratch dir is under tmpdir");
  rmSync(scratch, { recursive: true, force: true });
});

const HEAD = "abc1234def5678abc1234def5678abc1234def56";
const OLD = "0ld1234def5678abc1234def5678abc1234def56";
const NOW = Date.parse("2026-12-02T12:00:00Z");
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();

// What the one `gh` query answers. Each argument is the part a test is about.
const check = (conclusion, title, result, minutes = 30, app = "coderabbitai") => ({
  app: { slug: app },
  checkRuns: {
    nodes: [{
      status: conclusion ? "COMPLETED" : "IN_PROGRESS",
      conclusion,
      title,
      summary: conclusion ? `Result: ${result}\nRun ID: \`0\`\n\n| Step | Status | Time |` : title,
      startedAt: ago(minutes),
      completedAt: conclusion ? ago(minutes) : null,
    }],
  },
});
const status = (state, description, minutes = 30, login = "coderabbitai") => ({ context: "CodeRabbit", state, description, createdAt: ago(minutes), creator: { login } });
const comment = (body, minutes = 30, login = "coderabbitai", type = "Bot") => ({ author: { login, __typename: type }, body, createdAt: ago(minutes), updatedAt: ago(minutes) });
const ask = (body, minutes) => comment(body, minutes, "dev", "User");
const review = (id, body, oid = HEAD) => ({ fullDatabaseId: String(id), submittedAt: ago(30), body, commit: { oid } });
const pull = ({ checks = [], statuses = [], reviews = [], comments = [], oid = HEAD, ...pr } = {}) => ({
  number: 12,
  state: "OPEN",
  isDraft: false,
  headRefName: "fix/retry-backoff-0901",
  headRefOid: HEAD,
  commits: { nodes: [{ commit: { oid, status: statuses.length ? { contexts: statuses } : null, checkSuites: { nodes: checks } } }] },
  reviews: { nodes: reviews },
  comments: { nodes: comments },
  ...pr,
});
const stateOf = (pr) => decide(pull(pr), NOW).state;

test("each check run CodeRabbit leaves on the head maps to one state", () => {
  const cases = [
    ["reviewed", check("SUCCESS", "Finished", "Success - Review completed")],
    ["reviewed", check("SUCCESS", "Finished", "Success - Prior review carried forward")],
    ["pending", check(null, "Review in progress")],
    ["failed", check("NEUTRAL", "Review failed", "Error - Review failed")],
    ["failed", check("FAILURE", "Review failed", "Error - Summary could not be published")],
    ["failed", check("CANCELLED", "Review cancelled", "Cancelled - Head commit changed")],
    ["limit", check("NEUTRAL", "Review rate limited", "Rate limited - Review rate limited")],
    ["paused", check("SKIPPED", "Review paused", "Skipped - Review paused")],
    ["skipped", check("SKIPPED", "Review skipped", "Skipped - Review skipped")],
    ["skipped", check("SKIPPED", "Path filters excluded 3 files from this review", "Skipped - Path filters excluded 3 files from this review")],
    ["skipped", check("SKIPPED", "Review skipped: 141 files exceed the limit of 100", "Skipped - Review skipped: 141 files exceed the limit of 100")],
  ];
  for (const [state, run] of cases) assert.equal(stateOf({ checks: [run] }), state, run.checkRuns.nodes[0].summary);
  assert.equal(decide(pull({ checks: [cases[4][1]] }), NOW).detail, "Summary could not be published", "the cause, not the title");
});

test("the commit status, where check runs are off, maps the same way, and a green one that failed is not reviewed", () => {
  const cases = [
    ["reviewed", status("SUCCESS", "Review completed")],
    ["pending", status("PENDING", "Review in progress")],
    ["failed", status("SUCCESS", "Internal error occurred during review")],
    ["failed", status("SUCCESS", "GitHub rate limit blocked review")],
    ["limit", status("SUCCESS", "Review rate limited")],
    ["skipped", status("SUCCESS", "Review skipped: bot user not eligible for review")],
  ];
  for (const [state, context] of cases) assert.equal(stateOf({ statuses: [context] }), state, context.description);
});

test("only CodeRabbit's own report on the head counts, and the newest one wins", () => {
  const done = check("SUCCESS", "Finished", "Success - Review completed", 5);
  assert.equal(stateOf({ checks: [check("SUCCESS", "Finished", "Success - Review completed", 5, "github-actions")] }), "none", "another app's check by that name");
  assert.equal(stateOf({ statuses: [status("SUCCESS", "Review completed", 5, "someone")] }), "none", "another account's status by that name");
  assert.equal(stateOf({ checks: [done], oid: OLD }), "none", "a report on a commit that is no longer the head");
  assert.equal(stateOf({ checks: [done, check("SKIPPED", "Review paused", "Skipped - Review paused", 9)] }), "reviewed");
  assert.equal(stateOf({ checks: [check("SUCCESS", "Finished", "Success - Review completed", 9), check(null, "Review in progress", "", 1)] }), "pending");
});

test("with no report: a review of the head counts, a draft is named, and an old summary comment is told, not trusted", () => {
  assert.equal(stateOf({ reviews: [review(5, "**Actionable comments posted: 2**")] }), "reviewed");
  assert.equal(stateOf({ reviews: [review(5, "")] }), "none", "an empty body is CodeRabbit answering a reply");
  assert.equal(stateOf({ reviews: [review(5, "**Actionable comments posted: 2**", OLD)] }), "none");
  assert.equal(stateOf({ isDraft: true }), "draft");
  assert.equal(stateOf({ isDraft: true, checks: [check("SKIPPED", "Review skipped", "Skipped - Review skipped")] }), "draft");
  assert.equal(stateOf({ isDraft: true, checks: [check("SUCCESS", "Finished", "Success - Review completed")] }), "reviewed", "a draft CodeRabbit reviewed");
  assert.equal(stateOf({ state: "MERGED", checks: [check("SUCCESS", "Finished", "Success - Review completed")] }), "closed");
  const stale = decide(pull({ comments: [comment("> [!NOTE]\n> ## Reviews paused\n> \n> text")] }), NOW);
  assert.deepEqual([stale.state, stale.detail], ["none", "Reviews paused"]);
});

test("a limit names when its wait ends, from CodeRabbit's comment, and an hour when it names no time", () => {
  const limited = check("NEUTRAL", "Review rate limited", "Rate limited - Review rate limited", 30);
  const until = (body, minutes = 30) => decide(pull({ checks: [limited], comments: body ? [comment(`> ## Review limit reached\n> \n> ${body}`, minutes)] : [] }), NOW).until;
  const after = (minutes) => new Date(NOW + minutes * 60_000).toISOString();
  // 30 minutes ago, so N minutes from then, and one minute of slack.
  assert.equal(until("**Next included review available in 52 minutes.**"), after(23));
  assert.equal(until("Otherwise, wait until the next included review is available.\n> **Or wait 40 minutes for your next included review.**"), after(11));
  assert.equal(until("**Next included review available in 1 hour and 5 minutes.**"), after(36));
  assert.equal(until("**Next included review available in 1 minute.**", 10), after(-8), "counted from the comment when it is newer than the check");
  assert.equal(until(null), after(31));
});

test("a review asked for in the last 10 minutes is pending, and one that changed nothing is named", () => {
  const failed = check("NEUTRAL", "Review failed", "Error - Review failed", 30);
  const paused = check("SKIPPED", "Review paused", "Skipped - Review paused", 2);
  assert.equal(stateOf({ checks: [failed], comments: [ask("@coderabbitai full review", 2)] }), "pending");
  assert.equal(stateOf({ checks: [paused], comments: [ask("@coderabbitai review", 3)] }), "pending", "asked just before the report landed");
  assert.equal(stateOf({ checks: [failed], comments: [ask("@coderabbitai On your review of line 4: no.", 2)] }), "failed", "a chat message is not a request");
  assert.equal(stateOf({ checks: [failed], comments: [comment("@coderabbitai full review", 2)] }), "failed", "CodeRabbit quoting its own command is not one either");
  const again = decide(pull({ checks: [failed], comments: [ask("@coderabbitai full review", 20)] }), NOW);
  assert.deepEqual([again.state, again.asked], ["failed", ago(20)]);
  const twice = decide(pull({ checks: [failed, check("NEUTRAL", "Review failed", "Error - Review failed", 12)], comments: [ask("@coderabbitai full review", 20)] }), NOW);
  assert.equal(twice.asked, ago(20), "it failed again after the request");
  const refused = decide(pull({ checks: [check("NEUTRAL", "Review rate limited", "Rate limited - Review rate limited", 90), check("NEUTRAL", "Review rate limited", "Rate limited - Review rate limited", 15)], comments: [ask("@coderabbitai review", 16)] }), NOW);
  assert.equal(refused.asked, undefined, "each limit's wait ends in a request of its own");
});

test("the line says what to do next, and never to ask twice", () => {
  const line = (pr, extra) => say({ ...decide(pull(pr), NOW), ...extra }, NOW);
  const failed = check("NEUTRAL", "Review failed", "Error - Review failed", 30);
  const limited = (minutes) => ({ checks: [check("NEUTRAL", "Review rate limited", "Rate limited - Review rate limited", minutes)] });
  assert.equal(line({ checks: [check("SUCCESS", "Finished", "Success - Review completed")] }), "reviewed (Review completed)");
  assert.equal(line({ state: "MERGED" }), "closed (merged): nothing is left to review, so report it and stop");
  assert.match(line({ checks: [failed] }), /^failed \(Review failed\): .*post one `@coderabbitai full review`/);
  assert.match(line({ checks: [failed], comments: [ask("@coderabbitai full review", 20)] }), /^failed .*already asked for.*report it and stop/);
  assert.match(line(limited(30)), /^limit .*31 minutes.*`cr wait`/);
  assert.match(line(limited(70)), /^limit .*wait is over: post one `@coderabbitai review`/);
  const skipped = check("SKIPPED", "Review skipped", "Skipped - Review skipped", 30);
  assert.match(line({ checks: [skipped] }), /^skipped \(Review skipped\): .*post one `@coderabbitai review`, then `cr wait` again/);
  assert.match(line({ checks: [skipped], comments: [ask("@coderabbitai review", 20)] }), /^skipped .*already asked for.*report it and stop/);
  for (const words of ["Path filters excluded 1 file from this review", "Review skipped: 141 files exceed the limit of 100"]) {
    assert.match(line({ checks: [check("SKIPPED", words, `Skipped - ${words}`, 30)] }), /^skipped .*: the head is not reviewed, so report it and stop$/, words);
  }
  assert.match(line({ checks: [check(null, "Review in progress")] }, { capped: 75 }), /^pending .*75-minute cap/);
});

// A wait on a clock that moves only when the wait sleeps. `looks` are the pull requests each look
// sees, the last one for good; an Error is a look that failed.
async function wait(looks, maxMinutes = 75) {
  let clock = NOW;
  let seen = 0;
  const result = await waitFor({
    maxMinutes,
    now: () => clock,
    sleep: async (ms) => void (clock += ms),
    look: () => {
      const next = looks[Math.min(seen++, looks.length - 1)];
      if (next instanceof Error) throw next;
      return decide(next, clock);
    },
  });
  return { ...result, minutes: (clock - NOW) / 60_000, looks: seen };
}
const running = pull({ checks: [check(null, "Review in progress", "", 1)] });
const finished = pull({ checks: [check("SUCCESS", "Finished", "Success - Review completed", 0)] });

test("cr wait ends when the review lands, at its cap, and at once on a state waiting won't change", async () => {
  const landed = await wait([pull(), running, running, finished]);
  assert.deepEqual([landed.state, landed.minutes, landed.capped], ["reviewed", 3, undefined]);
  const capped = await wait([running], 5);
  assert.deepEqual([capped.state, capped.minutes, capped.capped], ["pending", 5, 5]);
  const none = await wait([running], 0);
  assert.deepEqual([none.looks, none.capped], [1, 0]);
  for (const [title, result] of [["Review paused", "Skipped - Review paused"], ["Review skipped", "Skipped - Review skipped"]]) {
    assert.equal((await wait([pull({ checks: [check("SKIPPED", title, result)] })])).minutes, 0, title);
  }
});

test("cr wait sits out a limit it can, and says so at once when the limit outlasts its cap", async () => {
  const limited = pull({ checks: [check("NEUTRAL", "Review rate limited", "Rate limited - Review rate limited", 0)], comments: [comment("> ## Review limit reached\n> **Next included review available in 20 minutes.**", 0)] });
  const over = await wait([limited]);
  assert.deepEqual([over.state, over.minutes], ["limit", 21]);
  assert.match(say(over, NOW + 21 * 60_000), /wait is over/);
  assert.equal((await wait([limited], 10)).minutes, 0);
});

test("cr wait gives up after 10 silent minutes on a head, counted again when the head moves", async () => {
  assert.deepEqual([(await wait([pull()])).state, (await wait([pull()])).minutes], ["none", 10]);
  const pushed = pull({ headRefOid: OLD, oid: OLD });
  assert.equal((await wait([pull(), pull(), pull(), pull(), pushed])).minutes, 14);
});

test("cr wait rides out a few failed looks, and stops on the first look's error or the fifth in a row", async () => {
  const down = new Error("error connecting to api.github.com");
  assert.equal((await wait([running, down, down, down, down, finished])).state, "reviewed");
  await assert.rejects(wait([down]), /error connecting/);
  await assert.rejects(wait([running, down]), /error connecting/);
});

// A checkout with these files in references/CR reviews/.
let checkouts = 0;
function checkout(files) {
  const root = path.join(scratch, `repo-${++checkouts}`);
  const dir = path.join(root, "references", "CR reviews");
  mkdirSync(dir, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  return root;
}

test("the round facts come from the PR's findings files, and the baseline is a review, never a comment id", () => {
  const pr = pull({ reviews: [review(6100000001, "**Actionable comments posted: 3**", OLD), review(6100000002, "", OLD), review(6100000003, "**Actionable comments posted: 1**"), review(6100000004, "🧹 Nitpick comments (2)")] });
  const fresh = roundFacts(checkout({}), pr);
  assert.deepEqual([fresh.round, fresh.newest, fresh.baseline, fresh.nextFile], [0, null, null, "references/CR reviews/pr12-retry-backoff-round1.md"]);
  assert.deepEqual(fresh.since.map((r) => [r.id, r.actionable]), [["6100000001", 3], ["6100000003", 1], ["6100000004", null]]);

  assert.equal(roundFacts(checkout({}), pull({ headRefName: "x/a$(id)`b`;c" })).nextFile, "references/CR reviews/pr12-a-id-b-c-round1.md", "a fork names its own branch");

  const root = checkout({
    "pr12-retry-round9.md": "# R\n\n**Source:** CodeRabbit GitHub App review `6100000001`, submitted 2026-12-01T09:00:00Z\n",
    "pr12-retry-round10.md": "Source: CodeRabbit walkthrough comment `6200000009`, updated 2026-12-01T10:00:00Z, no review object\n",
    "pr12-retry-round10.md.resolved": "",
    "pr123-other-round11.md": "Source: CodeRabbit GitHub App review `6100000004`\n",
  });
  const later = roundFacts(root, pr);
  assert.deepEqual([later.round, later.newest, later.baseline, later.nextFile], [10, "references/CR reviews/pr12-retry-round10.md", "6100000001", "references/CR reviews/pr12-retry-round11.md"]);
  assert.deepEqual(later.since.map((r) => r.id), ["6100000003", "6100000004"]);

  const several = checkout({ "pr12-retry-round1.md": "Source: CodeRabbit GitHub App reviews `6100000001`, submitted 2026-12-01T09:00:00Z,\nand `6100000003`, submitted 2026-12-01T09:30:00Z\n\nsee `6100000004`\n" });
  assert.equal(roundFacts(several, pr).baseline, "6100000003", "the newest of the ones the Source line lists");
});

test("a review's actionable count is read in each of CodeRabbit's wordings, and one with no count says so instead of 0", () => {
  const mark = (n) => `<li>A finding.<!-- actionable-inline:${String(n).repeat(8)} --></li>`;
  const top = "<!-- coderabbit-ai-generated:v1 -->\n\n<!-- actionable-findings-layout:v1 -->\n\n";
  const counted = (body, inline) => roundFacts(checkout({}), pull({ reviews: [{ ...review(6100000001, body), comments: { totalCount: inline } }] })).since[0].actionable;
  for (const [what, body, inline, n] of [
    ["until 12-01", "**Actionable comments posted: 3**", 3, 3],
    ["until 12-01, none", "**Actionable comments posted: 0**\n\n🧹 Nitpick comments (2)", 0, 0],
    ["in brackets", "<!-- coderabbit-ai-generated:v1 -->\n**Actionable comments posted (9)**", 6, 9],
    ["a second batch of that review", "**Review continued from previous batch...**", 3, 3],
    ["since 12-12, one finding not posted inline", `${top}**5 actionable comments inline** · <sub>Major</sub> 2`, 4, 5],
    ["since 12-12, one", `${top}**1 actionable comment inline**`, 1, 1],
    ["a list with no number", `${top}## Review comments\n\n#### Inline Comments\n\n${mark(1)}\n${mark(2)}\n${mark(2)}`, 1, 2],
    ["findings in the body alone", `${top}## Actionable comments\n\n<li>A finding.</li>`, 0, null],
    ["outside the diff alone", `${top}### Outside the diff (1)`, 0, null],
    ["a count quoted from the diff", "### Outside the diff (1)\n\n> + **Actionable comments posted: 0**", 0, null],
  ]) assert.equal(counted(body, inline), n, what);
});

test("a branch is under triage when a .resolved carries its slug", () => {
  const root = checkout({ "pr12-retry-backoff-round1.md.resolved": "", "pr14-retry-backoff-round1.md.resolved": "", "pr13-other-round1.md": "" });
  assert.equal(underTriage(root, () => "fix/retry-backoff-0901"), 14, "the newest PR when two share a slug");
  assert.equal(underTriage(root, () => "other"), null, "a findings file not triaged yet");
  assert.equal(underTriage(root, () => "main"), null);
  assert.equal(underTriage(path.join(scratch, "nowhere"), () => assert.fail("no branch is read when there are no files")), null);
});
