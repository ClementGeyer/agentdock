import { expect, test } from "vitest";
import {
  type Checked,
  downloading,
  isCheckDue,
  known,
  parseChecked,
  startCheck,
  type UpdateState,
  updateRow,
} from "./update";

const NOW = Date.parse("2026-12-25T12:00:00Z");
const hoursAgo = (h: number) => NOW - h * 60 * 60_000;
const checked = (latest: string | null, hours = 1): Checked => ({ at: hoursAgo(hours), latest });

test("checks at most once every six hours", () => {
  expect(isCheckDue(null, NOW)).toBe(true);
  expect(isCheckDue(NOW, NOW)).toBe(false);
  expect(isCheckDue(hoursAgo(6) + 1, NOW)).toBe(false);
  expect(isCheckDue(hoursAgo(6), NOW)).toBe(true);
  // The clock went back: waiting for it to catch up could take years.
  expect(isCheckDue(hoursAgo(-1), NOW)).toBe(true);
});

test("a later version is an update, the same or an older one is not", () => {
  const step = (latest: string, running: string) => known(checked(latest), running, NOW).step;
  expect(known(checked("1.1.0"), "1.0.0", NOW)).toEqual({ step: "available", version: "1.1.0" });
  expect(step("1.10.0", "1.9.0")).toBe("available");
  expect(step("2.0.0", "1.9.9")).toBe("available");
  expect(step("1.0.0", "1.0.0")).toBe("current");
  // Installed since the check, by the app or by hand.
  expect(step("1.1.0", "1.1.0")).toBe("current");
  expect(step("1.9.0", "1.10.0")).toBe("current");
});

test("being current is only believed until the next check is due, an update found stays", () => {
  expect(known(checked("1.0.0", 5), "1.0.0", NOW).step).toBe("current");
  expect(known(checked("1.0.0", 6), "1.0.0", NOW).step).toBe("unknown");
  expect(known(checked("1.1.0", 600), "1.0.0", NOW).step).toBe("available");
  expect(known(checked(null), "1.0.0", NOW).step).toBe("unknown");
  expect(known({ at: null, latest: null }, "1.0.0", NOW).step).toBe("unknown");
});

test("a check counts as soon as it starts, and only forgets what may have changed", () => {
  expect(startCheck(checked("1.0.0", 9), "1.0.0", NOW)).toEqual({ at: NOW, latest: null });
  expect(startCheck(checked("1.1.0", 9), "1.0.0", NOW)).toEqual({ at: NOW, latest: "1.1.0" });
  expect(startCheck({ at: null, latest: null }, "1.0.0", NOW)).toEqual({ at: NOW, latest: null });
});

test("what was saved is read back, and damage is ignored", () => {
  expect(parseChecked(JSON.stringify(checked("1.1.0")))).toEqual(checked("1.1.0"));
  for (const damaged of [null, "null", "{oops", "{}", '{"at":"noon","latest":2}']) {
    expect(parseChecked(damaged)).toEqual({ at: null, latest: null });
  }
});

test("the row shows words or a button", () => {
  const row = (state: UpdateState, asked?: boolean) => {
    const { words, action } = updateRow(state, "1.0.0", asked);
    return words ?? (action && [action.label, action.does]);
  };
  expect(updateRow({ step: "off" }, "1.0.0")).toEqual({});
  expect(row({ step: "unknown" })).toEqual(["Check for updates", "check"]);
  expect(row({ step: "checking" })).toBe("Checking for updates");
  expect(row({ step: "available", version: "1.1.0" })).toEqual(["Update to 1.1.0", "install"]);
  expect(row(downloading(0, 0))).toBe("Downloading");
  expect(row({ step: "installing" })).toBe("Installing, then restarting");
});

test("up to date is only said to who asked, with the running version, else the row offers to check", () => {
  const button = { action: { label: "Check for updates", does: "check" } };
  expect(updateRow({ step: "current" }, "1.0.6")).toEqual(button);
  expect(updateRow({ step: "current" }, "1.0.6", true)).toEqual({ words: "Up to date (v1.0.6)" });
  // Asking changes nothing else: a check that failed has no words.
  expect(updateRow({ step: "unknown" }, "1.0.6", true)).toEqual(button);
  for (const state of [
    { step: "off" },
    { step: "checking" },
    { step: "available", version: "1.1.0" },
    { step: "available", version: "1.1.0", failed: true },
    downloading(1, 2),
    { step: "installing" },
  ] satisfies UpdateState[]) {
    expect(updateRow(state, "1.0.6", true)).toEqual(updateRow(state, "1.0.6"));
  }
});

test("only a failed install says so, and it can be tried again", () => {
  const update = { step: "available", version: "1.1.0" } as const;
  expect(updateRow(update, "1.0.0").hint).toBe("agentdock restarts by itself");
  expect(updateRow({ ...update, failed: true }, "1.0.0")).toEqual({
    hint: "The update did not install",
    action: { label: "Update to 1.1.0", does: "install" },
  });
});

test("the download counts in whole percents, when its size is known", () => {
  const words = (received: number, size: number) => updateRow(downloading(received, size), "1.0.0").words;
  expect(words(0, 3000)).toBe("Downloading 0%");
  expect(words(1999, 3000)).toBe("Downloading 66%");
  expect(words(3000, 3000)).toBe("Downloading 100%");
  expect(words(3100, 3000)).toBe("Downloading 100%");
  expect(words(1999, 0)).toBe("Downloading");
});
