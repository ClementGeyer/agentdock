import { expect, test } from "vitest";
import { pullAgent, workflowAgent } from "./agent";
import { pull } from "./fixtures";

const signed = (...messages: string[]) => ({ nodes: messages.map((message) => ({ commit: { message } })) });
const of = (...messages: string[]) => pullAgent(pull(1, [], { signatures: signed(...messages) }));

test("the commit signature names the AI and its model", () => {
  const message =
    "feat: x\n\nCo-authored-by: Clément GEYER <c@x.y>\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>";
  expect(of(message)).toEqual({ name: "Claude", model: "Opus 5.5" });
  expect(of("x\n\nCo-Authored-By: Claude Opus 5.6 (1M context) <a@b>")).toEqual({
    name: "Claude",
    model: "Opus 5.6",
  });
});

test("the latest commit wins, and a missing model is never invented", () => {
  const by = (name: string) => `x\n\nCo-Authored-By: ${name} <a@b>`;
  expect(of(by("Claude Sonnet 5.5"), by("Claude Opus 5.5"))?.model).toBe("Opus 5.5");
  expect(of(by("Claude Sonnet 5.5"), "a commit by hand")?.model).toBe("Sonnet 5.5");
  expect(of(by("Claude Code"))).toEqual({ name: "Claude", model: null });
  expect(of(by("Codex"))).toEqual({ name: "Codex", model: null });
});

test("without a signature, the account or the branch tells", () => {
  const bot = pull(1, [], { author: { login: "copilot-swe-agent" } });
  expect(pullAgent(bot)).toEqual({ name: "Copilot", model: null });
  expect(pullAgent(pull(1, [], { headRefName: "claude/issue-1-x" }))?.name).toBe("Claude");
});

test("a person is not an AI", () => {
  expect(of("fix typo\n\nCo-authored-by: Claudette Martin <c@x.y>")).toBeNull();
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
