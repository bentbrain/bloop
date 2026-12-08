import { useCallback, useEffect, useState } from "react"
import { defaultSettings, loadSettings, saveSettings, watchSettings, type Settings } from "@/lib/settings"

export function useSettings() {
  const [settings, setSettings] = useState<Settings>(defaultSettings)
  useEffect(() => {
    void loadSettings().then(setSettings)
    return watchSettings(setSettings)
  }, [])
  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => ({ ...current, ...patch }))
    void saveSettings(patch)
  }, [])
  return [settings, update] as const
}
