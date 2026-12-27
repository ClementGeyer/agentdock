import { useEffect, useState } from "react";
import { isDevBuild } from "../platform";

/** Whether this is `agentdock Dev`. False until Tauri has answered, just after the start. */
export function useDevBuild() {
  const [dev, setDev] = useState(false);
  useEffect(() => void isDevBuild().then(setDev), []);
  return dev;
}
