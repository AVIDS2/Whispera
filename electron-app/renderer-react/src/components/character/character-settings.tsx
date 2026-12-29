import { MousePointer2, Pause, Sparkles, Smile, Shapes, ChevronDown, SlidersHorizontal, WandSparkles, RotateCw, Zap } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { CharacterTuningPanel } from "@/components/character/character-tuning"

export type CharacterShape = "blob" | "pebble" | "bean" | "egg" | "squircle" | "tablet" | "capsule" | "cylinder" | "hex" | "gem" | "crystal" | "wedge" | "shield" | "dome" | "arch" | "cloud" | "teardrop" | "leaf"
export type CharacterColor = "cosmic" | "black" | "brown" | "red" | "orange" | "yellow" | "green" | "cyan" | "blue" | "violet" | "magenta" | "gray"
export type CharacterExpression = "runtime" | "idle" | "listening" | "excited" | "surprised" | "suspicious" | "angry" | "drowsy" | "happy" | "curious" | "confused" | "bored" | "proud" | "shy" | "sad" | "laughing" | "scared" | "playful"
export type CharacterInkMode = "preset" | "linear" | "radial"
export type CharacterPose = { turn: number; tilt: number; roll: number }
export type CharacterOffset = { tx: number; ty: number; spin: number }

export type CharacterSettings = {
  shape: CharacterShape
  color: CharacterColor
  expression: CharacterExpression
  followPointer: boolean
  autoTricks: boolean
  paused: boolean
  inkMode: CharacterInkMode
  inkFrom: string
  inkTo: string
  inkAngle: number
  manualHold: boolean
  pose: CharacterPose
  offset: CharacterOffset
}

export type CharacterAction = "spin" | "bounce" | "burst"

export const defaultCharacterSettings: CharacterSettings = {
  shape: "blob",
  color: "cosmic",
  expression: "runtime",
  followPointer: true,
  autoTricks: true,
  paused: false,
  inkMode: "preset",
  inkFrom: "#ff8838",
  inkTo: "#0e74e0",
  inkAngle: 135,
  manualHold: false,
  pose: { turn: 17, tilt: -14, roll: 29 },
  offset: { tx: 0, ty: 0, spin: 0 },
}

const shapeValues = new Set<string>([
  "blob", "pebble", "bean", "egg", "squircle", "tablet", "capsule", "cylinder", "hex", "gem", "crystal", "wedge", "shield", "dome", "arch", "cloud", "teardrop", "leaf",
])
const colorValues = new Set<string>([
  "cosmic", "black", "brown", "red", "orange", "yellow", "green", "cyan", "blue", "violet", "magenta", "gray",
])
const expressionValues = new Set<string>([
  "runtime", "idle", "listening", "excited", "surprised", "suspicious", "angry", "drowsy", "happy", "curious", "confused", "bored", "proud", "shy", "sad", "laughing", "scared", "playful",
])
const inkModeValues = new Set<string>(["preset", "linear", "radial"])
const hexColorPattern = /^#[0-9a-f]{6}$/i

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {}
}

function numberInRange(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

function createDefaultCharacterSettings(): CharacterSettings {
  return {
    ...defaultCharacterSettings,
    pose: { ...defaultCharacterSettings.pose },
    offset: { ...defaultCharacterSettings.offset },
  }
}

export function readInitialCharacterSettings(): CharacterSettings {
  try {
    const parsed = JSON.parse(globalThis.localStorage?.getItem("jarvis.character.settings") ?? globalThis.localStorage?.getItem("jarvis.react.character") ?? "null") as Partial<CharacterSettings> | null
    if (!parsed) return createDefaultCharacterSettings()
    const pose = objectValue(parsed.pose)
    const offset = objectValue(parsed.offset)
    const color = typeof parsed.color === "string" && colorValues.has(parsed.color)
      ? parsed.color as CharacterColor
      : defaultCharacterSettings.color
    return {
      shape: typeof parsed.shape === "string" && shapeValues.has(parsed.shape) ? parsed.shape as CharacterShape : defaultCharacterSettings.shape,
      color,
      expression: typeof parsed.expression === "string" && expressionValues.has(parsed.expression) ? parsed.expression as CharacterExpression : defaultCharacterSettings.expression,
      followPointer: typeof parsed.followPointer === "boolean" ? parsed.followPointer : defaultCharacterSettings.followPointer,
      autoTricks: typeof parsed.autoTricks === "boolean" ? parsed.autoTricks : defaultCharacterSettings.autoTricks,
      paused: typeof parsed.paused === "boolean" ? parsed.paused : defaultCharacterSettings.paused,
      inkMode: color === "cosmic"
        ? "preset"
        : typeof parsed.inkMode === "string" && inkModeValues.has(parsed.inkMode)
          ? parsed.inkMode as CharacterInkMode
          : defaultCharacterSettings.inkMode,
      inkFrom: typeof parsed.inkFrom === "string" && hexColorPattern.test(parsed.inkFrom) ? parsed.inkFrom : defaultCharacterSettings.inkFrom,
      inkTo: typeof parsed.inkTo === "string" && hexColorPattern.test(parsed.inkTo) ? parsed.inkTo : defaultCharacterSettings.inkTo,
      inkAngle: numberInRange(parsed.inkAngle, defaultCharacterSettings.inkAngle, 0, 360),
      manualHold: typeof parsed.manualHold === "boolean" ? parsed.manualHold : defaultCharacterSettings.manualHold,
      pose: {
        turn: numberInRange(pose.turn, defaultCharacterSettings.pose.turn, -90, 90),
        tilt: numberInRange(pose.tilt, defaultCharacterSettings.pose.tilt, -90, 90),
        roll: numberInRange(pose.roll, defaultCharacterSettings.pose.roll, -90, 90),
      },
      offset: {
        tx: numberInRange(offset.tx, defaultCharacterSettings.offset.tx, -90, 90),
        ty: numberInRange(offset.ty, defaultCharacterSettings.offset.ty, -90, 90),
        spin: numberInRange(offset.spin, defaultCharacterSettings.offset.spin, -180, 180),
      },
    }
  } catch {
    return createDefaultCharacterSettings()
  }
}

const shapeItems = [
  { label: "团子", value: "blob" },
  { label: "卵石", value: "pebble" },
  { label: "豆形", value: "bean" },
  { label: "蛋形", value: "egg" },
  { label: "方圆", value: "squircle" },
  { label: "石板", value: "tablet" },
  { label: "胶囊", value: "capsule" },
  { label: "圆筒", value: "cylinder" },
  { label: "六角", value: "hex" },
  { label: "宝石", value: "gem" },
  { label: "水晶", value: "crystal" },
  { label: "楔形", value: "wedge" },
  { label: "盾形", value: "shield" },
  { label: "穹顶", value: "dome" },
  { label: "拱门", value: "arch" },
  { label: "云朵", value: "cloud" },
  { label: "水滴", value: "teardrop" },
  { label: "叶片", value: "leaf" },
]

const swatches: Record<CharacterColor, string> = {
  cosmic: "linear-gradient(135deg,#5bdeff,#5f6cf8 47%,#eb8acc)", black: "#141417", brown: "#986443",
  red: "#fc565d", orange: "#ff9447", yellow: "#f7ca43", green: "#45cc84", cyan: "#33c9ca",
  blue: "#438dff", violet: "#9472ff", magenta: "#ec66ba", gray: "#969da9",
}

const colorItems: { label: string; value: CharacterColor }[] = [
  { label: "星云", value: "cosmic" },
  { label: "墨黑", value: "black" },
  { label: "棕褐", value: "brown" },
  { label: "绯红", value: "red" },
  { label: "暖橙", value: "orange" },
  { label: "杏黄", value: "yellow" },
  { label: "翠绿", value: "green" },
  { label: "青碧", value: "cyan" },
  { label: "湛蓝", value: "blue" },
  { label: "紫罗兰", value: "violet" },
  { label: "品红", value: "magenta" },
  { label: "石墨", value: "gray" },
]

const expressionItems = [
  { label: "跟随实时状态", value: "runtime" },
  { label: "休息", value: "idle" },
  { label: "倾听", value: "listening" },
  { label: "兴奋", value: "excited" },
  { label: "惊讶", value: "surprised" },
  { label: "怀疑", value: "suspicious" },
  { label: "生气", value: "angry" },
  { label: "困倦", value: "drowsy" },
  { label: "高兴", value: "happy" },
  { label: "好奇", value: "curious" },
  { label: "困惑", value: "confused" },
  { label: "无聊", value: "bored" },
  { label: "得意", value: "proud" },
  { label: "害羞", value: "shy" },
  { label: "难过", value: "sad" },
  { label: "大笑", value: "laughing" },
  { label: "害怕", value: "scared" },
  { label: "调皮", value: "playful" },
]

export function CharacterSettingsPanel({
  settings,
  onSettingsChange,
  onAction,
}: {
  settings: CharacterSettings
  onSettingsChange: (settings: CharacterSettings) => void
  onAction: (action: CharacterAction) => void
}) {
  const update = <Key extends keyof CharacterSettings>(key: Key, value: CharacterSettings[Key]) => {
    onSettingsChange({ ...settings, [key]: value })
  }

  const locked = settings.paused || settings.manualHold
  return (
    <div className="character-options">
      <div className="mini-stage" aria-hidden="true">
        <svg className="stage-art" viewBox="0 0 340 136" preserveAspectRatio="xMidYMid slice" fill="none">
          <circle cx="41" cy="90" r="38" fill="var(--art-bg)"/>
          <rect x="236" y="24" width="92" height="92" rx="30" transform="rotate(22 282 70)" fill="var(--art-2)"/>
          <path fill="var(--art-3)" d="M79 14Q81 32 99 34Q81 36 79 54Q77 36 59 34Q77 32 79 14"/>
          <path fill="var(--tone)" d="M261 68Q263 80 275 82Q263 84 261 96Q259 84 247 82Q259 80 261 68"/>
          <circle cx="292" cy="46" r="5" fill="var(--art-3)"/><circle cx="96" cy="106" r="4" fill="var(--tone)"/>
        </svg>
        <svg width="120" height="120"><use href="#companion-figure" width="100%" height="100%" /></svg>
      </div>
      <div className="quick-actions">
        <Button variant="ghost" disabled={locked} onClick={() => onAction("spin")}><RotateCw />旋转</Button>
        <Button variant="ghost" disabled={locked} onClick={() => onAction("bounce")}><WandSparkles />弹跳</Button>
        <Button variant="ghost" disabled={locked} onClick={() => onAction("burst")}><Zap />粒子</Button>
      </div>
      {locked && <p className="pane-note">{settings.paused ? "恢复动画后可预览动作" : "关闭手动姿态后可预览动作"}</p>}
      <h3>外观</h3>
      <div className="option-group">
        <div className="option-row">
          <span><Shapes/>身形</span>
          <Select items={shapeItems} value={settings.shape} onValueChange={(value) => { if (value) update("shape", value as CharacterShape) }}>
            <SelectTrigger aria-label="选择角色身形"><SelectValue /></SelectTrigger>
            <SelectContent align="end"><SelectGroup>{shapeItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectGroup></SelectContent>
          </Select>
        </div>
        <div className="option-row">
          <span><Smile/>表情</span>
          <Select items={expressionItems} value={settings.expression} onValueChange={(value) => { if (value) update("expression", value as CharacterExpression) }}>
            <SelectTrigger aria-label="选择角色表情"><SelectValue /></SelectTrigger>
            <SelectContent align="end"><SelectGroup>{expressionItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectGroup></SelectContent>
          </Select>
        </div>
        <div className="ink-options">
          <div className="flex justify-between">配色<span className="pane-value">{settings.inkMode === "preset" ? colorItems.find(item => item.value === settings.color)?.label : "自定义渐变"}</span></div>
          <div className="swatches" role="group" aria-label="角色配色">
            {colorItems.map(({ label, value }) => (
              <button key={value} type="button" title={label} aria-label={label}
                aria-pressed={settings.inkMode === "preset" && value === settings.color}
                onClick={() => onSettingsChange({ ...settings, color: value, inkMode: "preset" })}>
                <span style={{ background: swatches[value] }} />
              </button>
            ))}
          </div>
        </div>
      </div>
      <h3>互动</h3>
      <div className="option-group">
        {([["followPointer", "跟随指针"], ["autoTricks", "自动小动作"], ["paused", "暂停动画"]] as const).map(([key, label]) => (
          <label key={key} className="option-row">
            <span>{key==="followPointer"?<MousePointer2/>:key==="paused"?<Pause/>:<Sparkles/>}{label}</span><Switch checked={settings[key] && !(key === "followPointer" && locked)}
              onCheckedChange={(value) => key === "followPointer" && value
                ? onSettingsChange({ ...settings, followPointer: true, manualHold: false, paused: false })
                : update(key, value)} aria-label={label} />
          </label>
        ))}
      </div>
      {locked && <p className="pane-note">指针跟随已暂停。打开跟随后会解除手动姿态和动画暂停。</p>}
      <details className="pane-details" onToggle={(event) => {
        if (event.currentTarget.open) event.currentTarget.scrollIntoView({
          block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        })
      }}>
        <summary><SlidersHorizontal />姿态与渐变<ChevronDown /></summary>
        <CharacterTuningPanel settings={settings} onSettingsChange={onSettingsChange} />
      </details>
    </div>
  )
}
