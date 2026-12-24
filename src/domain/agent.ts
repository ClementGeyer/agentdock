import type { RawPull } from "../github/types";
import type { Agent } from "./model";

/** How each AI signs: its account on GitHub, its branch prefix, and its name in "Co-authored-by" lines. */
const AGENTS: { name: string; account: RegExp; branch: RegExp; signature: RegExp }[] = [
  { name: "Claude", account: /^claude$/, branch: /^claude\//, signature: /^claude\b/i },
  {
    name: "Codex",
    account: /^(chatgpt-codex-connector|openai-codex)$/,
    branch: /^codex\//,
    signature: /^codex\b/i,
  },
  { name: "Copilot", account: /^copilot(-swe-agent)?$/i, branch: /^copilot\//, signature: /^copilot\b/i },
  { name: "Cursor", account: /^cursor$/, branch: /^cursor\//, signature: /^cursor\b/i },
  { name: "Devin", account: /^devin-ai-integration$/, branch: /^devin\//, signature: /^devin\b/i },
  { name: "Jules", account: /^google-labs-jules$/, branch: /^jules\//, signature: /^google-labs-jules\b/i },
  { name: "Grok", account: /^grok$/, branch: /^grok\//, signature: /^grok\b/i },
];

/** "claude-opus-5-6" gives "Opus 5.6". Null for anything that is not clearly a model. */
function claudeModel(id: string): string | null {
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

/** The AI that the repo's own Claude workflow starts. */
export function workflowAgent(workflow: string | null): Agent {
  const id = /--model[ =]+["']?([\w.:-]+)|^\s*model:\s*["']?([\w.:-]+)/m.exec(workflow ?? "");
  return {
    name: "Claude",
    model: claudeModel(id?.[1] ?? id?.[2] ?? ""),
    effort: claudeEffort(workflow),
  };
}

function signedBy(message: string): Agent | null {
  let found: Agent | null = null;
  for (const line of message.matchAll(/^co-authored-by:\s*([^<\n]+)/gim)) {
    const signature = (line[1] ?? "").trim();
    const agent = AGENTS.find((a) => a.signature.test(signature));
    if (!agent) continue;
    // "Claude Opus 5.5" names the model, "Claude Code" and "claude[bot]" do not.
    const model = /^Claude ([A-Z][a-z]+ \d+(?:\.\d+)?)\b/.exec(signature)?.[1] ?? null;
    if (!found || (!found.model && model)) found = { name: agent.name, model, effort: null };
  }
  return found;
}

/** The AI behind a pull request, or null for a person. The latest signed commit knows best, but never the effort. */
export function pullAgent(pull: RawPull): Agent | null {
  const signed = (pull.signatures?.nodes ?? [])
    .map((n) => signedBy(n.commit.message))
    .filter((a) => a !== null)
    .reverse();
  const known = signed.find((a) => a.model) ?? signed[0];
  if (known) return known;
  const agent =
    AGENTS.find((a) => a.account.test(pull.author?.login ?? "")) ??
    AGENTS.find((a) => a.branch.test(pull.headRefName));
  return agent ? { name: agent.name, model: null, effort: null } : null;
}
