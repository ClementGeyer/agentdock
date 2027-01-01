import { describe, expect, test } from "vitest";
import {
  agentBranch,
  commentAgent,
  commitAgent,
  commitSession,
  isClaude,
  isCodingWorkflow,
  pullAgent,
  toolByLogin,
  workflowAgent,
} from "./agent";
import { AGENT_TOOLS, CLAUDE_CODE } from "./agents.config";
import { pull } from "./fixtures";

const signed = (...messages: string[]) => ({ nodes: messages.map((message) => ({ commit: { message } })) });
const of = (...messages: string[]) => pullAgent(pull(1, [], { signatures: signed(...messages) }));

describe("the table of the AI tools", () => {
  test("has each tool once, and no account or branch that two of them share", () => {
    const names = "Claude Code, Codex, Copilot, Cursor, Devin, Jules, Grok".split(", ");
    expect(AGENT_TOOLS.map((t) => t.name)).toEqual(names);
    const marks = AGENT_TOOLS.flatMap((t) => [
      t.id,
      ...new Set([...t.botLogins, ...t.appSlugs].map((login) => `@${login}`)),
      ...t.branchPrefixes,
    ]);
    expect(new Set(marks).size).toBe(marks.length);
  });

  test.each(AGENT_TOOLS.map((t) => [t.name, t] as const))(
    "is all it takes to recognize %s",
    (_name, tool) => {
      const { name } = tool;
      for (const login of [...tool.botLogins, ...tool.appSlugs]) {
        for (const form of [login, `${login}[bot]`, login.toUpperCase()]) {
          expect(toolByLogin(form), form).toBe(tool);
        }
        expect(pullAgent(pull(1, [], { author: { login } }))?.name).toBe(name);
      }
      for (const prefix of tool.branchPrefixes) {
        expect(agentBranch(`${prefix}issue-12-x`)).toEqual({ tool, issue: 12 });
        expect(agentBranch(`${prefix}fix-12-x`)).toEqual({ tool, issue: null });
        expect(pullAgent(pull(1, [], { headRefName: `${prefix}x` }))?.name).toBe(name);
      }
    },
  );

  test("does not take a person, a maintenance bot or their branches for one", () => {
    for (const login of ["ClementGeyer", "claude-fan", "dependabot[bot]", "", null, undefined]) {
      expect(toolByLogin(login), String(login)).toBeUndefined();
    }
    for (const ref of ["main", "my-claude/issue-3-x", "claude-issue-3-x", "issue-3-x"]) {
      expect(agentBranch(ref), ref).toBeNull();
    }
  });

  test("says which comments and which workflows are Claude's", () => {
    expect(["claude", "claude[bot]", "copilot-swe-agent", "ClementGeyer", null].map(isClaude)).toEqual([
      true,
      true,
      false,
      false,
      false,
    ]);
    expect(CLAUDE_CODE.workflowNames?.every(isCodingWorkflow)).toBe(true);
    expect(isCodingWorkflow("claude code")).toBe(true);
    for (const name of ["Claude Code Review", "CI", "Next issue"]) expect(isCodingWorkflow(name)).toBe(false);
  });
});

test("a Claude-Session line is a signature too, without a model", () => {
  const session = "Claude-Session: https://claude.ai/code/session_01";
  const claude = (model: string | null) => ({ name: "Claude Code", model, effort: null });
  expect(of(`x\n\n${session}`)).toEqual(claude(null));
  expect(of(`x\n\n${session}\nCo-Authored-By: Claude Opus 5.6 <a@b>`)).toEqual(claude("Opus 5.6"));
  expect(of("x\n\nClaude-Session:")).toBeNull();
  expect(of("Document the Claude-Session: line")).toBeNull();
});

test("a commit names its AI by its signature, else by its account, and its session by its line", () => {
  const by = (login: string, message: string) => commitAgent({ message, author: { user: { login } } })?.name;
  expect(by("sarahc", "x\n\nCo-Authored-By: Claude <a@b>")).toBe("Claude Code");
  expect(by("copilot-swe-agent[bot]", "x")).toBe("Copilot");
  expect(by("copilot-swe-agent[bot]", "x\n\nCo-Authored-By: Claude <a@b>")).toBe("Claude Code");
  expect([by("sarahc", "x"), by("github-actions[bot]", "x")]).toEqual([undefined, undefined]);
  expect(commitAgent({ message: "x", author: null })).toBeNull();

  const session = "https://claude.ai/code/session_01";
  expect(commitSession(`x\n\nCo-Authored-By: Claude <a@b>\nClaude-Session: ${session}\n`)).toBe(session);
  expect(["x", "x\n\nClaude-Session:", "Read the Claude-Session: line"].map(commitSession)).toEqual([
    null,
    null,
    null,
  ]);
});

test.each([
  ["Codex", "Codex (GPT-6) <199175422+chatgpt-codex-connector[bot]@users.noreply.github.com>"],
  ["Copilot", "copilot-swe-agent[bot] <198982749+Copilot@users.noreply.github.com>"],
  ["Cursor", "Cursor <cursoragent@cursor.com>"],
  ["Devin", "Devin AI <158243242+devin-ai-integration[bot]@users.noreply.github.com>"],
  ["Jules", "google-labs-jules[bot] <1+google-labs-jules[bot]@users.noreply.github.com>"],
  ["Grok", "Grok Build <cursoragent@cursor.com>"],
])("%s is told by the signature that it leaves on GitHub", (name, signature) => {
  expect(of(`x\n\nCo-authored-by: ${signature}`)?.name).toBe(name);
});

test("the commit signature names the AI and its model", () => {
  const message =
    "feat: x\n\nCo-authored-by: Clément GEYER <c@x.y>\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>";
  expect(of(message)).toEqual({ name: "Claude Code", model: "Opus 5.5", effort: null });
  expect(of("x\n\nCo-Authored-By: Claude Opus 5.6 (1M context) <a@b>")).toEqual({
    name: "Claude Code",
    model: "Opus 5.6",
    effort: null,
  });
});

test("the latest commit wins, and a missing model is never invented", () => {
  const by = (name: string) => `x\n\nCo-Authored-By: ${name} <a@b>`;
  expect(of(by("Claude Sonnet 5.5"), by("Claude Opus 5.5"))?.model).toBe("Opus 5.5");
  expect(of(by("Claude Sonnet 5.5"), "a commit by hand")?.model).toBe("Sonnet 5.5");
  expect(of(by("Claude Code"))).toEqual({ name: "Claude Code", model: null, effort: null });
  expect(of(by("Codex"))).toEqual({ name: "Codex", model: null, effort: null });
});

test("without a signature, the account or the branch tells", () => {
  const bot = pull(1, [], { author: { login: "copilot-swe-agent" } });
  expect(pullAgent(bot)).toEqual({ name: "Copilot", model: null, effort: null });
  expect(pullAgent(pull(1, [], { headRefName: "claude/issue-1-x" }))?.name).toBe("Claude Code");
});

describe("a pull request that several AI tools worked on", () => {
  const commits = (...list: [login: string, message: string][]) => ({
    nodes: list.map(([login, message]) => ({ commit: { message, author: { user: { login } } } })),
  });
  const by = (name: string) => `x\n\nCo-authored-by: ${name} <a@b>`;
  const agentOn = (login: string, signatures: ReturnType<typeof commits>, headRefName = "feature") =>
    pullAgent(pull(1, [], { author: { login }, signatures, headRefName }));

  test("is of the cloud agent that opened it, whoever signed a commit later", () => {
    const fixed = commits(["Claude", by("Claude Opus 5.6")], ["sarahc", by("Copilot Autofix powered by AI")]);
    const claude = { name: "Claude Code", model: "Opus 5.6", effort: null };
    expect(agentOn("anthropic-code-agent", fixed)).toEqual(claude);
    expect(agentOn("google-labs-jules", fixed)?.name).toBe("Jules");
    expect(agentOn("cursor", commits(["sarahc", "by hand"]))?.name).toBe("Cursor");
  });

  test("is of the last one that committed, when a person opened it", () => {
    const signed = commits(["sarahc", by("Codex")], ["sarahc", by("Cursor")], ["sarahc", "by hand"]);
    expect(agentOn("sarahc", signed)?.name).toBe("Cursor");
    expect(agentOn("sarahc", signed, "claude/fix-x")?.name).toBe("Cursor");
    // The account of an AI does not have to sign.
    expect(agentOn("sarahc", commits(["cursoragent", "x"], ["sarahc", "by hand"]))?.name).toBe("Cursor");
  });
});

test("the last AI that commented on an issue is the one on it", () => {
  const by = (login: string) => ({ author: { login }, body: "", createdAt: "" });
  const last = (...logins: string[]) => commentAgent(logins.map(by))?.name;
  expect(last("sarahc", "devin-ai-integration", "sarahc")).toBe("Devin");
  expect(last("devin-ai-integration[bot]", "copilot-swe-agent")).toBe("Copilot");
  expect([last("sarahc", "dependabot"), last()]).toEqual([undefined, undefined]);
});

test("a person is not an AI", () => {
  for (const name of ["Claudette Martin", "Devin Park", "Jules Roy"]) {
    expect(of(`fix typo\n\nCo-authored-by: ${name} <c@x.y>`), name).toBeNull();
  }
  expect(toolByLogin("grok")).toBeUndefined();
  expect(pullAgent(pull(1, [], { author: { login: "ClementGeyer" }, headRefName: "patch-3" }))).toBeNull();
});

test("the model of a running job comes from the workflow file", () => {
  const model = (text: string | null) => workflowAgent(text).model;
  expect(model("claude_args: >-\n  --model claude-opus-5-6\n  --allowedTools x")).toBe("Opus 5.6");
  expect(model("          model: claude-sonnet-5-20260101")).toBe("Sonnet 5");
  // biome-ignore lint/suspicious/noTemplateCurlyInString: this is GitHub Actions syntax
  expect(model("model: ${{ vars.MODEL }}")).toBeNull();
  expect(model("claude_args: --max-turns 5")).toBeNull();
  expect(model(null)).toBeNull();
});

describe("the effort comes from the workflow file", () => {
  const effort = (text: string | null) => workflowAgent(text).effort;
  // biome-ignore lint/suspicious/noTemplateCurlyInString: this is GitHub Actions syntax
  const expression = "${{ inputs.effort || 'high' }}";
  const args = (flag: string) =>
    `claude_args: >-\n  --model claude-opus-5-6\n  ${flag}\n  --allowedTools "Bash(npm:*)"`;

  test.each(["low", "medium", "high", "xhigh", "max", "ultracode"])("%s is a level", (level) => {
    expect(effort(args(`--effort ${level}`))).toBe(level);
    expect(effort(args(`--effort ${level.toUpperCase()}`))).toBe(level);
  });

  test.each([
    ["the flag with a space", args("--effort high")],
    ["the flag with an equals sign", args("--effort=high")],
    ["double quotes", args('--effort "high"')],
    ["quotes after an equals sign", args("--effort='high'")],
    ["one line of arguments", 'claude_args: "--model claude-opus-5-6 --effort high"'],
    ["the env variable", "env:\n  CLAUDE_CODE_EFFORT_LEVEL: high"],
    ["the env variable in quotes", 'env:\n  CLAUDE_CODE_EFFORT_LEVEL: "high"\n  OTHER: max'],
    ["the settings", `settings: '{"effortLevel":"high"}'`],
    ["a settings block", 'settings: |\n  {\n    "effortLevel": "high"\n  }'],
  ])("reads %s", (_name, text) => {
    expect(effort(text)).toBe("high");
  });

  test("the flag wins over the env variable, which wins over the settings", () => {
    const settings = `settings: '{"effortLevel":"low"}'`;
    const env = "env:\n  CLAUDE_CODE_EFFORT_LEVEL: medium";
    expect(effort([settings, env, args("--effort max")].join("\n"))).toBe("max");
    expect(effort([settings, env].join("\n"))).toBe("medium");
    // What wins is not a level: showing the other one would be wrong.
    expect(effort([env, args("--effort auto")].join("\n"))).toBeNull();
  });

  test.each([
    ["no workflow", null],
    ["no effort", args("--max-turns 5")],
    ["an unknown level", args("--effort highest")],
    ["auto", args("--effort auto")],
    ["an expression", args(`--effort ${expression}`)],
    ["an empty value", args('--effort ""')],
    ["a flag without a value", args("--effort")],
    ["another flag", args("--effort-something high")],
    ["the end of another flag", args("--no--effort high")],
    ["auto in the env", "env:\n  CLAUDE_CODE_EFFORT_LEVEL: auto"],
    ["an expression in the env", `env:\n  CLAUDE_CODE_EFFORT_LEVEL: ${expression}`],
    ["an empty env variable", "env:\n  CLAUDE_CODE_EFFORT_LEVEL:\n  high: x"],
    ["another env variable", "env:\n  MY_CLAUDE_CODE_EFFORT_LEVEL: high"],
    ["auto in the settings", `settings: '{"effortLevel":"auto"}'`],
    ["a comment", "# claude_args: --effort high\nenv: # CLAUDE_CODE_EFFORT_LEVEL: high"],
  ])("finds nothing in %s", (_name, text) => {
    expect(effort(text)).toBeNull();
  });
});
