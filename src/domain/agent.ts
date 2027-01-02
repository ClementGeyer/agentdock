import type { RawComment, RawCommit, RawPull } from "../github/types";
import { AGENT_TOOLS, type AgentTool, CLAUDE_CODE } from "./agents.config";
import type { LiveSource } from "./live";
import type { Agent } from "./model";

/** An account, the same way for both APIs: GraphQL says "claude" where REST says "claude[bot]". */
export const accountKey = (login: string) => login.toLowerCase().replace(/\[bot\]$/, "");

/** The AI tool behind an account, or undefined. */
export function toolByLogin(login: string | null | undefined): AgentTool | undefined {
  if (!login) return undefined;
  const key = accountKey(login);
  return AGENT_TOOLS.find((t) => [...t.botLogins, ...t.appSlugs].some((known) => accountKey(known) === key));
}

/** Reads a branch like "claude/issue-12-x": whose it is, and the number of the issue when it names one. */
export function agentBranch(ref: string): { tool: AgentTool; issue: number | null } | null {
  for (const tool of AGENT_TOOLS) {
    const prefix = tool.branchPrefixes.find((p) => ref.startsWith(p));
    if (!prefix) continue;
    const issue = /^issue-(\d+)-/.exec(ref.slice(prefix.length))?.[1];
    return { tool, issue: issue ? Number(issue) : null };
  }
  return null;
}

/** Claude's own account. Its comments carry the progress of a task. */
export const isClaude = (login: string | null | undefined) => toolByLogin(login) === CLAUDE_CODE;

/** Does this Actions workflow make an AI code? */
export const isCodingWorkflow = (name: string) =>
  AGENT_TOOLS.some((t) => t.workflowNames?.some((known) => known.toLowerCase() === name.toLowerCase()));

const agentOf = (tool: AgentTool, model: string | null = null): Agent => ({
  name: tool.name,
  model,
  effort: null,
});

/** "claude-opus-5-6" gives "Opus 5.6". Null for anything that is not clearly a model. */
export function claudeModel(id: string): string | null {
  const match = /claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?!\d)/.exec(id);
  if (!match?.[1]) return null;
  const family = match[1].charAt(0).toUpperCase() + match[1].slice(1);
  return `${family} ${match[2]}${match[3] ? `.${match[3]}` : ""}`;
}

const EFFORTS = ["low", "medium", "high", "xhigh", "max", "ultracode"];

/** Where a workflow sets the effort: the flag, the env variable, then the settings. The first one found decides. */
const EFFORT_FORMS = [
  /(?:^|\s)--effort(?:=|\s+)["']?([^\s"']*)/m,
  /\bCLAUDE_CODE_EFFORT_LEVEL["']?:[ \t]*["']?([^\s"',}]*)/,
  /"effortLevel"\s*:\s*"([^"]*)/,
];

/** Null for anything that is not clearly a level, such as "auto" or an expression. */
function claudeEffort(workflow: string | null): string | null {
  const text = (workflow ?? "").replace(/(^|\s)#.*$/gm, ""); // An option in a comment is turned off.
  const found = EFFORT_FORMS.map((form) => form.exec(text)).find((match) => match !== null);
  const level = found?.[1]?.toLowerCase() ?? "";
  return EFFORTS.includes(level) ? level : null;
}

/** The AI tool whose sessions a live source shows. */
export const liveTool = (source: LiveSource) => AGENT_TOOLS.find((t) => t.live?.source === source);

/** What a live session is called, before GitHub knows about it. */
export const liveAgent = (source: LiveSource): Agent => {
  const tool = liveTool(source);
  return { name: tool?.live?.name ?? tool?.name ?? source, model: null, effort: null };
};

/** The AI tool behind the name on a line. */
export const toolByName = (name: string) => AGENT_TOOLS.find((t) => t.name === name);

/** The AI that the repo's own Claude workflow starts. */
export function workflowAgent(workflow: string | null): Agent {
  const id = /--model[ =]+["']?([\w.:-]+)|^\s*model:\s*["']?([\w.:-]+)/m.exec(workflow ?? "");
  return { ...agentOf(CLAUDE_CODE, claudeModel(id?.[1] ?? id?.[2] ?? "")), effort: claudeEffort(workflow) };
}

function signedBy(message: string): Agent | null {
  let found: Agent | null = null;
  for (const line of message.split("\n")) {
    const tool = AGENT_TOOLS.find((t) => t.trailerPatterns.some((pattern) => pattern.test(line)));
    if (!tool) continue;
    // "Claude Opus 5.5" names the model, "Claude Code" and "claude[bot]" do not.
    const signature = line.replace(/^co-authored-by:\s*/i, "");
    const model = /^Claude ([A-Z][a-z]+ \d+(?:\.\d+)?)\b/.exec(signature)?.[1] ?? null;
    if (!found || (!found.model && model)) found = agentOf(tool, model);
  }
  return found;
}

/** The AI that signed a commit, or whose account made it. Null for a person, or any other bot. */
export function commitAgent(commit: RawCommit): Agent | null {
  const tool = toolByLogin(commit.author?.user?.login);
  return signedBy(commit.message) ?? (tool ? agentOf(tool) : null);
}

/** The AI that last commented on an issue, or null. A cloud agent does when it starts, before it has a pull request. */
export function commentAgent(comments: RawComment[]): Agent | null {
  const [last] = comments.flatMap((c) => toolByLogin(c.author?.login) ?? []).reverse();
  return last ? agentOf(last) : null;
}

/** The session of the AI tool that a commit was made in, when it has a line that names it. */
export function commitSession(message: string): string | null {
  for (const { sessionPattern } of AGENT_TOOLS) {
    for (const line of sessionPattern ? message.split("\n") : []) {
      const id = sessionPattern?.exec(line)?.[1];
      if (id) return id;
    }
  }
  return null;
}

/**
 * The AI behind a pull request, or null for a person. A cloud agent opens its own, and others can then sign a commit on
 * it, like the fixes of Copilot. For the local agent of a person, the latest signed commit knows best, and then the
 * branch. The effort is never there.
 */
export function pullAgent(pull: RawPull): Agent | null {
  const opener = toolByLogin(pull.author?.login);
  const signed = (pull.signatures?.nodes ?? [])
    .map((n) => commitAgent(n.commit))
    .filter((a) => a !== null)
    .filter((a) => !opener || a.name === opener.name)
    .reverse();
  const known = signed.find((a) => a.model) ?? signed[0];
  if (known) return known;
  const tool = opener ?? agentBranch(pull.headRefName)?.tool;
  return tool ? agentOf(tool) : null;
}
