import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { type ReactNode, useEffect, useState } from "react";
import { PROJECT_COLORS, type ProjectColor } from "../domain/identity";
import type { RepoChoice } from "../github/client";
import { countScreens, inApp, type Side } from "../platform";
import type { Settings } from "../state/settings";
import { isFollowed } from "../state/useDock";

interface Props {
  settings: Settings;
  repos: RepoChoice[];
  /** The followed projects and the color each one has now. */
  colors: Map<string, ProjectColor>;
  update: (change: Partial<Settings>) => void;
}

function Toggle(props: { on: boolean; onChange: (on: boolean) => void; children: ReactNode; hint?: string }) {
  return (
    <label className="setting">
      <span>
        {props.children}
        {props.hint && <small>{props.hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={props.on}
        checked={props.on}
        onChange={(e) => props.onChange(e.target.checked)}
      />
    </label>
  );
}

function Choice<T extends string | number | null>(props: {
  name: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="setting">
      <legend>{props.name}</legend>
      <span aria-hidden="true">{props.name}</span>
      <span className="choice">
        {props.options.map((o) => (
          <label key={o.label}>
            <input
              type="radio"
              name={props.name}
              className="sr-only"
              checked={props.value === o.value}
              onChange={() => props.onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </span>
    </fieldset>
  );
}

function ColorPicker(props: {
  repo: string;
  chosen: ProjectColor | undefined;
  current: ProjectColor;
  onChange: (color: ProjectColor | undefined) => void;
}) {
  const name = props.repo.split("/")[1] ?? props.repo;
  return (
    <fieldset className="setting">
      <legend>{`Color of ${name}`}</legend>
      <span className="color-name" data-color={props.current} aria-hidden="true">
        {name}
      </span>
      <span className="swatches">
        {[undefined, ...PROJECT_COLORS].map((color) => (
          <label key={color ?? "auto"} title={color ?? "automatic"}>
            <input
              type="radio"
              name={`color-${props.repo}`}
              className="sr-only"
              aria-label={color ?? "automatic"}
              checked={props.chosen === color}
              onChange={() => props.onChange(color)}
            />
            <span className="swatch" data-color={color}>
              {!color && "Auto"}
            </span>
          </label>
        ))}
      </span>
    </fieldset>
  );
}

function useAutostart() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (inApp) void isEnabled().then(setOn);
  }, []);
  const change = async (wanted: boolean) => {
    if (inApp) await (wanted ? enable() : disable());
    setOn(inApp ? await isEnabled() : wanted);
  };
  return [on, change] as const;
}

export function SettingsView({ settings, repos, colors, update }: Props) {
  const [autostart, setAutostart] = useAutostart();
  const [search, setSearch] = useState("");
  const [screens, setScreens] = useState(1);
  useEffect(() => void countScreens().then(setScreens), []);
  const wanted = search.trim().toLowerCase();
  const found = repos
    .filter((r) => r.repo.toLowerCase().includes(wanted))
    .sort((a, b) => Number(isFollowed(b, settings.follow)) - Number(isFollowed(a, settings.follow)));

  return (
    <div className="settings">
      <Choice<Side>
        name="Side of the screen"
        value={settings.side}
        options={[
          { value: "left", label: "Left" },
          { value: "right", label: "Right" },
        ]}
        onChange={(side) => update({ side })}
      />
      {screens > 1 && (
        <Choice<number | null>
          name="Screen"
          value={settings.screen}
          options={[
            { value: null, label: "Main" },
            ...Array.from({ length: screens }, (_, i) => ({ value: i, label: `${i + 1}` })),
          ]}
          onChange={(screen) => update({ screen })}
        />
      )}
      <Toggle on={autostart} onChange={(on) => void setAutostart(on)}>
        Start with Windows
      </Toggle>
      <Toggle
        on={settings.notifications}
        onChange={(notifications) => update({ notifications })}
        hint="Only when something is blocked, fails or is merged"
      >
        Notifications
      </Toggle>
      <Toggle
        on={settings.sample}
        onChange={(sample) => update({ sample })}
        hint="A pretend team at work, to try the dock"
      >
        Sample data
      </Toggle>

      {colors.size > 0 && <h2>Project colors</h2>}
      {[...colors].map(([repo, current]) => (
        <ColorPicker
          key={repo}
          repo={repo}
          chosen={settings.colors[repo]}
          current={current}
          onChange={(color) => {
            const { [repo]: _, ...others } = settings.colors;
            update({ colors: color ? { ...others, [repo]: color } : others });
          }}
        />
      ))}

      <h2>Followed repos</h2>
      <p className="hint">Repos with the labels ready, in-progress and blocked are followed by default.</p>
      {repos.length === 0 ? (
        <p className="hint">Your repos appear here once GitHub is connected.</p>
      ) : (
        <>
          <input
            type="search"
            className="search"
            placeholder="Find a repo"
            aria-label="Find a repo"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {found.map((r) => (
            <Toggle
              key={r.repo}
              on={isFollowed(r, settings.follow)}
              onChange={(on) => update({ follow: { ...settings.follow, [r.repo]: on } })}
            >
              {r.repo.split("/")[1]}
            </Toggle>
          ))}
          {found.length === 0 && <p className="hint">No repo matches “{search}”.</p>}
        </>
      )}
    </div>
  );
}
