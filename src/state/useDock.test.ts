// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { pull, repo } from "../domain/fixtures";
import { discover, fetchLive } from "../github/client";
import { DEFAULTS } from "./settings";
import { type DockState, useDock } from "./useDock";

vi.mock("../platform", () => ({ inApp: true }));
vi.mock("../github/client", async (original) => ({
  ...(await original<typeof import("../github/client")>()),
  discover: vi.fn(),
  fetchLive: vi.fn(),
}));

let state: DockState | undefined;
function Dock() {
  state = useDock(DEFAULTS);
  return null;
}

test("the login that GitHub gives for the viewer names them You", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const by = (login: string, name: string) => ({ author: { __typename: "User", login, name } });
  const openPulls = [pull(1, [], by("sarahc", "Sarah Chen")), pull(2, [], by("ClementGeyer", "Clément"))];
  vi.mocked(discover).mockResolvedValue({ login: "clementgeyer", repos: [{ repo: "o/app", auto: true }] });
  vi.mocked(fetchLive).mockResolvedValue({ data: [repo({ openPulls })], rate: null });

  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(createElement(Dock)));
  const people = state?.projects?.[0]?.items.map((i) => [i.number, i.person?.name]);
  act(() => root.unmount());

  expect(vi.mocked(fetchLive).mock.calls).toEqual([[["o/app"]]]);
  expect(Object.fromEntries(people ?? [])).toEqual({ 1: "Sarah", 2: "You" });
});
