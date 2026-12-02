/**
 * Display preferences that stay in this browser (localStorage) and are never
 * sent to the server.
 */
export type ThemeChoice = 'system' | 'light' | 'dark'
export interface LocalSettings {
  theme: ThemeChoice
  reduceMotion: boolean
}

const SETTINGS_KEY = 'calfinity.local-settings'
export const DEFAULT_SETTINGS: LocalSettings = {
  theme: 'system',
  reduceMotion: false,
}

/** Reads a JSON value from localStorage, ignoring storage that is blocked or corrupt. */
export function readStored<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

export function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage can be full or disabled; preferences then last for this page only.
  }
}

export function loadSettings(): LocalSettings {
  const stored = readStored<Partial<LocalSettings>>(SETTINGS_KEY)
  return {
    theme: ['system', 'light', 'dark'].includes(stored?.theme as string)
      ? (stored!.theme as ThemeChoice)
      : DEFAULT_SETTINGS.theme,
    reduceMotion: stored?.reduceMotion === true,
  }
}

export function saveSettings(settings: LocalSettings) {
  writeStored(SETTINGS_KEY, settings)
}

/** Reflects the settings on <html> so the stylesheet can pick them up. */
export function applySettings(
  settings: LocalSettings,
  root: HTMLElement = document.documentElement,
) {
  if (settings.theme === 'system') delete root.dataset.theme
  else root.dataset.theme = settings.theme
  if (settings.reduceMotion) root.dataset.motion = 'reduced'
  else delete root.dataset.motion
}
