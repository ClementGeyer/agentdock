import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { useEffect, useState } from "react";
import { systemName } from "../domain/feedback";
import { countScreens, inApp } from "../platform";
import type { Settings } from "../state/settings";
import type { GrokBuildKey } from "../state/useLive";
import type { Updater } from "../state/useUpdater";
import { Choice, Toggle } from "./controls";
import { GrokBuildRow } from "./GrokBuildRow";
import { NextIcon } from "./icons";
import { PositionRow } from "./PositionRow";
import { VersionRow } from "./VersionRow";
import { autostartLabel } from "./words";

interface Props {
  settings: Settings;
  dev: boolean;
  followed: number;
  grokBuild: GrokBuildKey;
  updater: Updater;
  update: (change: Partial<Settings>) => void;
  onRepos: () => void;
  onFeedback: () => void;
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
export function SettingsView(props: Props) {
  const { settings, dev, followed, grokBuild, updater, update, onRepos, onFeedback } = props;
  const [autostart, setAutostart] = useAutostart();
  const [screens, setScreens] = useState(1);
  useEffect(() => void countScreens().then(setScreens), []);

  return (
    <div className="settings settings-dock">
      <PositionRow position={settings.position} dev={dev} update={update} />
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
        {autostartLabel(systemName(navigator.userAgent))}
      </Toggle>
      <Toggle
        on={settings.notifications}
        onChange={(notifications) => update({ notifications })}
        hint="Only when something is blocked, fails or is merged"
      >
        Notifications
      </Toggle>
      <button type="button" className="setting setting-link" onClick={onRepos}>
        Followed repos
        <span>
          {followed}
          <NextIcon />
        </span>
      </button>
      <GrokBuildRow grokBuild={grokBuild} />
      <button type="button" className="setting setting-link" onClick={onFeedback}>
        Send feedback
        <NextIcon />
      </button>
      <VersionRow updater={updater} />
    </div>
  );
}
