import { z } from "zod"
import { storage } from "#imports"

export const densities = ["chill", "normal", "chaos"] as const
export const matchingModes = ["off", "keywords", "on-device"] as const

export const settingsSchema = z.object({
  enabled: z.boolean().catch(true),
  sound: z.boolean().catch(true),
  density: z.enum(densities).catch("normal"),
  bubbleSeconds: z.number().min(3).max(12).catch(7),
  commentPages: z.number().int().min(1).max(50).catch(25),
  chatReplay: z.boolean().catch(true),
  matching: z.enum(matchingModes).catch("on-device"),
})

export type Settings = z.infer<typeof settingsSchema>
export type Density = Settings["density"]
export type MatchingMode = Settings["matching"]

export const defaultSettings: Settings = settingsSchema.parse({})

const settingsItem = storage.defineItem<Record<string, unknown>>("sync:settings", { fallback: {} })

function parse(raw: unknown): Settings {
  return settingsSchema.parse(raw && typeof raw === "object" ? raw : {})
}

export async function loadSettings() {
  return parse(await settingsItem.getValue())
}

export async function saveSettings(patch: Partial<Settings>) {
  const next = { ...(await loadSettings()), ...patch }
  await settingsItem.setValue(next)
  return next
}

export function watchSettings(callback: (settings: Settings) => void) {
  return settingsItem.watch((raw) => callback(parse(raw)))
}
