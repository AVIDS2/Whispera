import { useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import type { RuntimeState } from "@/lib/realtime-store"

type CharacterHostProps = {
  phase: RuntimeState["phase"]
  className?: string
  priority?: boolean
}

type VisualHandle = {
  mount?: Element | null
  destroy?: () => void
  setCharacterSettings?: (settings: unknown) => void
  runCharacterAction?: (action: string) => void
}

type VisualWindow = Window & {
  __jarvisCharacterSceneLoaded?: boolean
  __jarvisCharacterSceneLoading?: boolean
  __whisperaVisual?: VisualHandle
}

export function GrokCharacterHost({ phase, className }: CharacterHostProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [isReady, setIsReady] = useState(false)

  useEffect(() => {
    const visualWindow = window as VisualWindow
    const mount = containerRef.current
    if (!mount) return

    let readyProbe: number | null = null
    let probeAttempts = 0

    const checkReady = () => {
      const visual = visualWindow.__whisperaVisual
      if (visual) {
        setIsReady(true)
        if (readyProbe !== null) {
          window.clearTimeout(readyProbe)
          readyProbe = null
        }
        return true
      }
      return false
    }

    const probeReady = () => {
      if (checkReady() || probeAttempts >= 50) return
      probeAttempts += 1
      readyProbe = window.setTimeout(probeReady, 80)
    }

    const handleReady = () => {
      checkReady()
    }

    window.addEventListener("whispera:visual-ready", handleReady)

    // 如果已经加载了脚本，直接检查或探测
    if (visualWindow.__whisperaVisual) {
      setIsReady(true)
    } else if (!visualWindow.__jarvisCharacterSceneLoaded && !visualWindow.__jarvisCharacterSceneLoading) {
      const script = document.createElement("script")
      script.src = "./character-scene.js"
      script.async = false
      visualWindow.__jarvisCharacterSceneLoading = true

      script.onload = () => {
        visualWindow.__jarvisCharacterSceneLoaded = true
        visualWindow.__jarvisCharacterSceneLoading = false
        probeReady()
      }
      script.onerror = () => {
        visualWindow.__jarvisCharacterSceneLoading = false
        console.error("[GrokCharacterHost] Failed to load character-scene.js")
      }
      document.head.appendChild(script)
    } else {
      probeReady()
    }

    return () => {
      window.removeEventListener("whispera:visual-ready", handleReady)
      if (readyProbe !== null) window.clearTimeout(readyProbe)
    }
  }, [])

  // 派发状态给 GrokCharacter 机芯
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("whispera:orb-state", { detail: { mode: phase } }))
  }, [phase])

  return (
    <div className={cn("relative size-full select-none overflow-hidden", className)}>
      {/* GrokCharacter 绑定的挂载容器 id 必须是 sceneBackdrop */}
      <div id="sceneBackdrop" ref={containerRef} className="scene-backdrop" aria-hidden="true">
        {!isReady && <FallbackGrokCharacter phase={phase} />}
      </div>
    </div>
  )
}

function FallbackGrokCharacter({ phase }: { phase: RuntimeState["phase"] }) {
  return (
    <div className={cn("fallback-character", `fallback-character--${phase}`)}>
      <div className="fallback-character__eyes" aria-hidden="true">
        <span />
        <span />
      </div>
      <div className="fallback-character__signal" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  )
}
