import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { useEffect, useState } from "react";
import { PLACES, type PlaceName, placeName } from "../domain/position";
import { countScreens, inApp } from "../platform";
import type { Settings } from "../state/settings";
import type { Updater } from "../state/useUpdater";
import { Choice, Toggle } from "./controls";
import { NextIcon } from "./icons";
import { VersionRow } from "./VersionRow";

interface Props {
  settings: Settings;
  followed: number;
  updater: Updater;
  update: (change: Partial<Settings>) => void;
  onRepos: () => void;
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

/** Only what concerns the whole dock. A project has its own page. */
export function SettingsView({ settings, followed, updater, update, onRepos }: Props) {
  const [autostart, setAutostart] = useAutostart();
  const [screens, setScreens] = useState(1);
  useEffect(() => void countScreens().then(setScreens), []);

  return (
    <div className="settings">
      <Choice<PlaceName>
        name="Position"
        value={placeName(settings.position)}
        options={[
          { value: "bottom-right", label: "Bottom right" },
          { value: "bottom-left", label: "Bottom left" },
          { value: "top-right", label: "Top right" },
          { value: "top-left", label: "Top left" },
          { value: "top-center", label: "Top center" },
        ]}
        onChange={(place) => update({ position: PLACES[place] })}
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
      <button type="button" className="setting setting-link" onClick={onRepos}>
        Followed repos
        <span>
          {followed}
          <NextIcon />
        </span>
      </button>
      <VersionRow updater={updater} />
    </div>
  );
}
