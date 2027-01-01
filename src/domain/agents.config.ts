/** Every AI tool and maintenance bot that agentdock knows. To add or correct one, change this file and no other. */

import type { LiveSource } from "./live";

export interface AgentTool {
  id: string;
  name: string;
  /**
   * UNVERIFIED: the accounts it uses on GitHub, as seen or documented at some point. Vendors rename them, so correct
   * them here. The case and a final "[bot]", which only the REST API adds, do not matter.
   */
  botLogins: string[];
  /** UNVERIFIED, like `botLogins`: its GitHub Apps. The account of an app is its slug. */
  appSlugs: string[];
  /** How the branches it makes start. */
  branchPrefixes: string[];
  /** The lines it leaves in a commit message. Each one is tested against a single line. */
  trailerPatterns: RegExp[];
  /** The one of these lines that names the session the commit was made in, with its id as the first group. */
  sessionPattern?: RegExp;
  /** What people write in a comment to call it. */
  mentions: string[];
  /** The Actions workflows that make it code, as opposed to its reviews. The case does not matter. */
  workflowNames?: string[];
  /** Where its sessions are seen before they push, and what they are called there when that is not its `name`. */
  live?: { source: LiveSource; name?: string };
}

/** The one that the `claude.yml` of a repo starts. */
export const CLAUDE_CODE: AgentTool = {
  id: "claude-code",
  name: "Claude Code",
  botLogins: ["claude"],
  appSlugs: ["claude", "anthropic-code-agent"],
  branchPrefixes: ["claude/"],
  trailerPatterns: [/^co-authored-by:\s*claude\b/i, /^claude-session:\s*\S/i],
  sessionPattern: /^claude-session:\s*(\S+)/i,
  mentions: ["@claude"],
  workflowNames: ["Claude", "Claude Code"],
  live: { source: "claude" },
};

export const AGENT_TOOLS: AgentTool[] = [
  CLAUDE_CODE,
  {
    id: "codex",
    name: "Codex",
    // GitHub signs the commits of "openai-code-agent" as "Codex".
    botLogins: ["openai-codex", "codex"],
    appSlugs: ["chatgpt-codex-connector", "openai-code-agent"],
    branchPrefixes: ["codex/"],
    trailerPatterns: [/^co-authored-by:\s*codex\b/i],
    mentions: ["@codex"],
    live: { source: "codex" },
  },
  {
    id: "copilot",
    name: "Copilot",
    botLogins: ["copilot"],
    appSlugs: ["copilot-swe-agent"],
    branchPrefixes: ["copilot/"],
    trailerPatterns: [/^co-authored-by:\s*copilot\b/i],
    mentions: ["@copilot"],
  },
  {
    id: "cursor",
    name: "Cursor",
    botLogins: ["cursoragent"],
    appSlugs: ["cursor"],
    branchPrefixes: ["cursor/"],
    trailerPatterns: [/^co-authored-by:\s*cursor\b/i],
    mentions: ["@cursor", "@cursoragent"],
    // The cloud agents of Grok Build still push as Cursor.
    live: { source: "grok-build", name: "Grok Build" },
  },
  {
    id: "devin",
    name: "Devin",
    botLogins: [],
    appSlugs: ["devin-ai-integration"],
    branchPrefixes: ["devin/"],
    // Devin alone is the first name of many people.
    trailerPatterns: [/^co-authored-by:\s*devin(?: ai|-ai-integration)\b/i],
    mentions: ["@devin-ai-integration"],
  },
  {
    id: "jules",
    name: "Jules",
    botLogins: [],
    appSlugs: ["google-labs-jules"],
    branchPrefixes: ["jules/"],
    trailerPatterns: [/^co-authored-by:\s*google-labs-jules\b/i],
    mentions: ["@jules"],
  },
  {
    id: "grok",
    name: "Grok",
    // The account "grok" is a person.
    botLogins: [],
    appSlugs: [],
    branchPrefixes: ["grok/"],
    trailerPatterns: [/^co-authored-by:\s*grok\b/i],
    mentions: ["@grok"],
  },
];

/** UNVERIFIED, like `botLogins`: accounts that only keep a repo up to date. */
export const NOISE_BOTS = ["dependabot", "renovate"];

/** The temporary branches of GitHub's merge queue start like this. */
export const MERGE_QUEUE_PREFIX = "gh-readonly-queue/";

/** The labels that hand an issue to an AI. */
export const TRIGGER_LABELS = ["ready"];
