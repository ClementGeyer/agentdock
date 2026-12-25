import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { UpdateState } from "../domain/update";
import { DEFAULTS } from "../state/settings";
import { SettingsView } from "./SettingsView";

/** The last row of the settings. */
const row = (state: UpdateState) => {
  const html = renderToStaticMarkup(
    createElement(SettingsView, {
      settings: DEFAULTS,
      followed: 0,
      updater: { version: "1.0.0", state, check: () => {}, install: () => {} },
      update: () => {},
      onRepos: () => {},
    }),
  );
  const start = html.indexOf('<div class="setting setting-version">');
  expect(start).toBeGreaterThan(html.indexOf("Followed repos"));
  return html.slice(start).replace(/<\/div><\/div>$/, "</div>");
};

test("in a browser or on sample data, the settings end with the version alone", () => {
  expect(row({ step: "off" })).toBe('<div class="setting setting-version"><span>Version 1.0.0</span></div>');
});

test("the version comes with a button when there is something to do, else with words", () => {
  const button = (label: string) => `<button type="button" class="button">${label}</button></div>`;
  const words = (text: string) => `<span>Version 1.0.0</span><span role="status">${text}</span></div>`;
  expect(row({ step: "unknown" })).toContain(`<span>Version 1.0.0</span>${button("Check for updates")}`);
  expect(row({ step: "available", version: "1.1.0" })).toContain(
    `<span>Version 1.0.0<small>agentdock restarts by itself</small></span>${button("Update to 1.1.0")}`,
  );
  expect(row({ step: "available", version: "1.1.0", failed: true })).toContain(
    `<small>The update did not install</small></span>${button("Update to 1.1.0")}`,
  );
  expect(row({ step: "checking" })).toContain(words("Checking for updates"));
  expect(row({ step: "current" })).toContain(words("Up to date"));
  expect(row({ step: "downloading", percent: 45 })).toContain(words("Downloading 45%"));
  expect(row({ step: "installing" })).toContain(words("Installing, then restarting"));
});
