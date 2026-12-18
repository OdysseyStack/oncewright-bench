// CodeRabbit's review of a pull request, as `odyssey.mjs cr state` and `cr wait` tell it to
// cr-triage, and the findings files bash-guard's push hint reads. One `gh` query a look, which
// changes nothing on GitHub, and nothing is written here.
//
// CodeRabbit reports on the head commit as a check run named CodeRabbit, or as a commit status of
// that name where check runs are off (docs.coderabbit.ai/pr-reviews/status-check). A green one
// doesn't mean reviewed: a run that was limited, or failed, passes too, so its words decide.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { REVIEWS } from "./handoff.mjs";

const MIN = 60_000;
// CodeRabbit starts within a minute or two of a push or a request. Past this it isn't coming.
const SILENT = 10 * MIN;
const BOT = "coderabbitai";
const ASK = /^\s*@coderabbitai\s+(?:full\s+review|review|resume)\b/im;
const UNIT = { second: 1000, minute: MIN, hour: 60 * MIN, day: 24 * 60 * MIN };

// GitHub's author filter wants the bot's name with [bot]; its answers give it without.
// shortcut: the last 100 CodeRabbit reviews, answers to replies included; page when a PR passes that.
const QUERY = `query($owner: String!, $repo: String!, $pr: Int!) {
  repository(owner: $owner, name: $repo) { pullRequest(number: $pr) {
    number state isDraft headRefName headRefOid
    commits(last: 1) { nodes { commit {
      oid
      status { contexts { context state description createdAt creator { login } } }
      checkSuites(last: 20, filterBy: { checkName: "CodeRabbit" }) { nodes {
        app { slug }
        checkRuns(last: 20, filterBy: { checkName: "CodeRabbit", checkType: ALL }) { nodes { status conclusion title summary startedAt completedAt } }
      } }
    } } }
    reviews(last: 100, author: "${BOT}[bot]") { nodes { fullDatabaseId submittedAt body commit { oid } comments { totalCount } } }
    comments(last: 30, orderBy: { field: UPDATED_AT, direction: ASC }) { nodes { author { login __typename } body createdAt updatedAt } }
  } }
}`;

// The pull request, from the repo `root` is a checkout of. Throws with gh's own message.
export function readPull(root, number) {
  const args = ["api", "graphql", "-f", `query=${QUERY}`, "-F", "owner={owner}", "-F", "repo={repo}", "-F", `pr=${number}`];
  const run = spawnSync("gh", args, { cwd: root, encoding: "utf8", timeout: MIN, maxBuffer: 64 * 1024 * 1024 });
  if (run.error?.code === "ENOENT") throw new Error("the GitHub CLI (gh) is not installed: https://cli.github.com");
  if (run.error) throw new Error(`gh did not answer (${run.error.code})`);
  if (run.status !== 0) throw new Error(run.stderr.trim() || `gh exited ${run.status}`);
  return JSON.parse(run.stdout).data.repository.pullRequest;
}

// A report's own words -> its state. Words not listed here are a failure CodeRabbit names.
function stateOf(words) {
  if (/^Review rate limited|^Review limit reached/i.test(words)) return "limit";
  if (/^Reviews? paused/i.test(words)) return "paused";
  if (/^Review skipped|^Incremental review skipped|^No files to review|^Too many files|^Path filters/i.test(words)) return "skipped";
  return /^Review completed|^Review approved|^Prior review carried forward|^No reviewable changes/i.test(words) ? "reviewed" : "failed";
}

// CodeRabbit's reports on a commit, oldest first: { state, words, from, at }, times in ms.
function reportsOn(commit) {
  const checks = (commit?.checkSuites?.nodes ?? []).filter((suite) => suite.app?.slug === BOT).flatMap((suite) => suite.checkRuns.nodes);
  const statuses = (commit?.status?.contexts ?? []).filter((s) => s.context === "CodeRabbit" && s.creator?.login === BOT);
  return [
    ...checks.map((run) => {
      const words = /^Result: [^\n]*? - ([^\n]+)/.exec(run.summary ?? "")?.[1].trim() ?? run.title ?? "";
      const said = stateOf(words);
      const done = run.conclusion === "SUCCESS" ? "reviewed" : run.conclusion === "SKIPPED" && said !== "paused" ? "skipped" : said;
      const from = Date.parse(run.startedAt);
      return { state: run.status === "COMPLETED" ? done : "pending", words, from, at: Date.parse(run.completedAt) || from };
    }),
    ...statuses.map((s) => {
      const at = Date.parse(s.createdAt);
      return { state: s.state === "PENDING" ? "pending" : stateOf(s.description ?? ""), words: s.description ?? "", from: at, at };
    }),
  ].sort((a, b) => a.from - b.from);
}

// When the limit a report met ends: the time CodeRabbit's comment names, plus a minute.
// shortcut: an hour when it names none, the free plan's window; `@coderabbitai rate limit` asks for it.
function limitEnds(report, comments) {
  const note = comments.filter((c) => /Review limit reached/.test(c.body)).at(-1);
  const named = /(?:available in|wait) ((?:\d+ (?:second|minute|hour|day)s?(?:,? and |, )?)+)/i.exec(note?.body ?? "")?.[1];
  const wait = named ? [...named.matchAll(/(\d+) (second|minute|hour|day)/gi)].reduce((sum, [, n, unit]) => sum + n * UNIT[unit.toLowerCase()], 0) : 60 * MIN;
  return Math.max(report.at, named ? Date.parse(note.updatedAt) : 0) + wait + MIN;
}

// Where CodeRabbit's review of the head stands. -> { state, detail, head }, the state one of
//   reviewed | pending | failed | limit | paused | skipped | draft | closed, or none: no report yet;
// with `until` on a limit, when its wait ends, and `asked`, when a review was last asked for to no effect.
export function decide(pr, now = Date.now()) {
  const head = pr.headRefOid;
  if (pr.state !== "OPEN") return { state: "closed", detail: pr.state.toLowerCase(), head };
  const reports = reportsOn(pr.commits.nodes.map((node) => node.commit).find((commit) => commit.oid === head));
  const last = reports.at(-1);
  const isBot = (c) => c.author?.login === BOT && c.author.__typename === "Bot";
  const bot = pr.comments.nodes.filter(isBot);
  let found = last && { state: last.state, detail: last.words };
  if (!found && pr.reviews.nodes.some((r) => r.commit?.oid === head && r.body.trim())) found = { state: "reviewed", detail: "a review of this commit" };
  // A summary comment may still be about the commit before, so its heading is told and never a state.
  const heading = bot.map((c) => /^> ## (Review[^\r\n]*)/m.exec(c.body)?.[1]).filter(Boolean).at(-1);
  found ??= { state: "none", detail: heading ?? "no report" };
  if (pr.isDraft && ["none", "skipped"].includes(found.state)) found.state = "draft";
  if (["reviewed", "pending"].includes(found.state)) return { ...found, head };

  const asked = Math.max(0, ...pr.comments.nodes.filter((c) => !isBot(c) && ASK.test(c.body)).map((c) => Date.parse(c.createdAt)));
  if (now - asked < SILENT) return { state: "pending", detail: `a review was asked for at ${new Date(asked).toISOString()}`, head };
  const result = { ...found, head };
  if (found.state === "limit") result.until = new Date(limitEnds(last, bot)).toISOString();
  // Each limit ends in a request of its own; any other report gets one request for the head.
  if (last && asked > (found.state === "limit" ? last.at : reports[0].from)) result.asked = new Date(asked).toISOString();
  return result;
}

// The state in words, with the one next step it allows.
export function say({ state, detail, until, asked, capped }, now = Date.now()) {
  const line = `${state} (${detail})`;
  const stop = "report it and stop";
  if (state === "reviewed") return line;
  if (state === "closed") return `${line}: nothing is left to review, so ${stop}`;
  if (state === "pending") return capped === undefined ? `${line}: \`cr wait\` waits for it` : `${line}: not done at this wait's ${capped}-minute cap, so ${stop}`;
  if (asked) return `${line}: a review was already asked for, at ${asked}, so ${stop}`;
  if (state === "failed") return `${line}: the head is not reviewed, though its check may be green; post one \`@coderabbitai full review\`, then \`cr wait\` again`;
  // A base branch other than the default gets no automatic review, so it reads as skipped until
  // asked; a skip over the files themselves (filtered out, none, too many) an ask can't change.
  if (state === "skipped" && !/^Path filters|^No files to review|^Too many files|files exceed/i.test(detail)) return `${line}: the head is not reviewed; post one \`@coderabbitai review\`, then \`cr wait\` again`;
  if (state === "limit") {
    const left = Math.ceil((Date.parse(until) - now) / MIN);
    if (left <= 0) return `${line}: the head is not reviewed and the limit's wait is over: post one \`@coderabbitai review\`, then \`cr wait\` again`;
    return `${line}: the next review is available in ${left} minutes, at ${until}; ${capped === undefined ? "`cr wait` waits that out" : `that is past this wait's ${capped}-minute cap, so ${stop}`}`;
  }
  if (state === "none") return `${line}: CodeRabbit has not reported on the head; \`cr wait\` gives it ${SILENT / MIN} minutes, and after that ${stop}`;
  return `${line}: the head is not reviewed, so ${stop}`;
}

// Looks once a minute until there is something to do or `maxMinutes` pass. A look that fails is
// tried again, except the first, and five in a row end the wait. -> the last look, with `capped`
// when the cap ended it.
export async function waitFor({ look, maxMinutes, now = Date.now, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  const end = now() + maxMinutes * MIN;
  let seen;
  let since; // when this wait first saw the head it is on
  let failures = 0;
  for (;;) {
    try {
      const next = look();
      if (next.head !== seen?.head) since = now();
      seen = next;
      failures = 0;
    } catch (err) {
      if (!seen || ++failures >= 5) throw err;
    }
    const limited = seen.state === "limit" && Date.parse(seen.until) > now() && !seen.asked;
    if (limited && Date.parse(seen.until) > end) return { ...seen, capped: maxMinutes };
    if (seen.state !== "pending" && !limited && !(seen.state === "none" && now() - since < SILENT)) return seen;
    if (now() >= end) return { ...seen, capped: maxMinutes };
    await sleep(Math.min(MIN, end - now()));
  }
}

const reviewFiles = (root) => {
  try {
    return readdirSync(path.join(root, REVIEWS));
  } catch {
    return []; // no findings file yet
  }
};

// How many actionable findings a review has, or null when nothing in it says. CodeRabbit has written
// the count three ways since September 2026, and from 2 December 2026 often only marks each finding it lists,
// so the highest of its number, those marks and GitHub's own count of the inline comments stands.
// Null is never 0: findings it can't post inline can sit in the body with no number at all.
function actionableIn({ body, comments }) {
  const stated = /^\*\*(?:Actionable comments posted(?:: | \()(\d+)|(\d+) actionable comments? inline)/m.exec(body);
  const marks = new Set(body.match(/<!-- actionable-inline:\w+/g)).size;
  const most = Math.max(Number(stated?.[1] ?? stated?.[2] ?? 0), marks, comments?.totalCount ?? 0);
  return stated || most ? most : null;
}

// What triage counts from: the rounds already triaged, the review the last one ended at, the
// reviews since, and the next findings file. An empty-bodied review is CodeRabbit answering a reply.
export function roundFacts(root, pr) {
  const rounds = reviewFiles(root)
    .map((name) => /^pr(\d+)-(.+)-round(\d+)\.md$/.exec(name))
    .filter((match) => match && Number(match[1]) === pr.number)
    .map(([name, , slug, round]) => ({ file: `${REVIEWS}/${name}`, slug, round: Number(round) }))
    .sort((a, b) => a.round - b.round);
  const reviews = pr.reviews.nodes.filter((r) => r.body.trim()).map((r) => ({ id: String(r.fullDatabaseId), commit: r.commit?.oid ?? null, submittedAt: r.submittedAt, actionable: actionableIn(r) }));
  // A clean round's Source line names a comment, whose ids run apart from reviews': only an id that
  // is one of this pull request's reviews counts.
  const cited = ({ file }) => {
    const source = /^\W*Source:\W*CodeRabbit(?:(?!\n\s*\n)[\s\S])*/m.exec(readFileSync(path.join(root, file), "utf8"))?.[0] ?? "";
    return reviews.map((r) => r.id).filter((id) => source.includes(id));
  };
  const newest = rounds.at(-1);
  const baseline = rounds.map(cited).filter((ids) => ids.length).at(-1)?.reduce((a, b) => (Number(a) > Number(b) ? a : b)) ?? null;
  const slug = newest?.slug ?? slugOf(pr.headRefName);
  return {
    round: newest?.round ?? 0,
    newest: newest?.file ?? null,
    baseline,
    since: reviews.filter((r) => Number(r.id) > Number(baseline ?? 0)),
    nextFile: `${REVIEWS}/pr${pr.number}-${slug}-round${(newest?.round ?? 0) + 1}.md`,
  };
}

// A branch's name in the findings files: after its last `/`, less a trailing number such as a date.
// A fork names its own branch, so what a shell would read in it is dropped.
const slugOf = (branch) => branch.split("/").pop().replace(/-\d+$/, "").replace(/[^\p{L}\p{N}._-]+/gu, "-");

// The pull request a branch's triaged rounds belong to, or null. `branch()` is read only when
// there are any.
export function underTriage(root, branch) {
  const triaged = reviewFiles(root).map((name) => /^pr(\d+)-(.+)-round\d+\.md\.resolved$/.exec(name)).filter(Boolean);
  if (triaged.length === 0) return null;
  const slug = slugOf(branch() ?? "");
  return Math.max(0, ...triaged.filter((match) => match[2] === slug).map((match) => Number(match[1]))) || null;
}
