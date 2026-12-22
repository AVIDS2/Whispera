import { useEffect, useState } from "react"
import { useRealtimeStore } from "@/lib/realtime-store"
import { readInitialCharacterSettings, type CharacterAction, type CharacterSettings } from "@/components/character/character-settings"
import { CompanionView } from "@/components/companion/companion-view"

const THEME_KEY = "jarvis.react.theme"

function readInitialTheme(): "light" | "dark" {
  try {
    return globalThis.localStorage?.getItem(THEME_KEY) === "light" ? "light" : "dark"
  } catch {
    return "dark"
  }
}

function App() {
  const runtime = useRealtimeStore()
  const [theme, setTheme] = useState<"light" | "dark">(readInitialTheme)
  const [characterSettings, setCharacterSettings] = useState<CharacterSettings>(readInitialCharacterSettings)

  useEffect(() => {
    try {
      globalThis.localStorage?.setItem(THEME_KEY, theme)
    } catch {
      // Ignore storage errors.
    }
    const root = document.documentElement
    root.classList.remove("light", "dark")
    root.classList.add(theme)
    window.dispatchEvent(new CustomEvent("whispera:character-theme", { detail: { theme } }))
  }, [theme])

  useEffect(() => {
    const syncCharacter = () => {
      window.dispatchEvent(new CustomEvent("whispera:character-settings", { detail: characterSettings }))
    }
    const restoreScene = () => {
      window.dispatchEvent(new CustomEvent("whispera:character-theme", { detail: { theme } }))
      syncCharacter()
    }
    syncCharacter()
    window.addEventListener("whispera:visual-ready", restoreScene)
    return () => window.removeEventListener("whispera:visual-ready", restoreScene)
  }, [characterSettings, theme])

  const updateCharacterSettings = (next: Partial<CharacterSettings>) => {
    setCharacterSettings((prev) => {
      const merged = { ...prev, ...next }
      try {
        globalThis.localStorage?.setItem("jarvis.character.settings", JSON.stringify(merged))
      } catch {
        // Ignore storage errors.
      }
      return merged
    })
  }

  const triggerCharacterAction = (action: CharacterAction) => {
    window.dispatchEvent(new CustomEvent("whispera:character-action", { detail: { action } }))
  }

  const statusLabel = runtime.connection === "live"
    ? runtime.serviceReady
      ? "已连接 · 就绪"
      : "实时通道已连接"
    : runtime.connection === "connecting"
      ? "正在连接..."
      : "等待通道连接"

  return (
    <CompanionView
      runtime={runtime}
      characterSettings={characterSettings}
      theme={theme}
      statusLabel={statusLabel}
      onThemeChange={setTheme}
      onUpdateCharacterSettings={updateCharacterSettings}
      onTriggerCharacterAction={triggerCharacterAction}
    />
  )
}

export default App
