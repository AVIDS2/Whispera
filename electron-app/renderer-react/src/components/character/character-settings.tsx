import { Palette, SlidersHorizontal, Cpu, WandSparkles, RotateCw, Zap } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { ButtonGroup } from "@/components/ui/button-group"
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldContent, FieldGroup, FieldTitle } from "@/components/ui/field"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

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
    const parsed = JSON.parse(globalThis.localStorage?.getItem("jarvis.react.character") || "null") as Partial<CharacterSettings> | null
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

const colorItems = [
  { label: "星云（当前皮肤）", value: "cosmic" },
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

  return (
    <Card className="h-auto w-full">
      <CardHeader className="py-3">
        <CardTitle className="flex items-center gap-2 text-sm"><Cpu data-icon="inline-start" />角色机芯</CardTitle>
      </CardHeader>
      <CardContent className="pt-6">
        <Tabs defaultValue="appearance" className="gap-5">
          <TabsList className="w-fit justify-start">
            <TabsTrigger value="appearance"><Palette data-icon="inline-start" />外观</TabsTrigger>
            <TabsTrigger value="tuning"><SlidersHorizontal data-icon="inline-start" />机芯调校</TabsTrigger>
          </TabsList>

          <TabsContent value="appearance">
            <FieldGroup>
          <Field orientation="responsive">
            <FieldContent>
              <FieldTitle>身形</FieldTitle>
            </FieldContent>
            <Select items={shapeItems} value={settings.shape} onValueChange={(value) => { if (typeof value === "string") update("shape", value as CharacterShape) }}>
              <SelectTrigger size="sm" className="w-full sm:w-52" aria-label="选择角色身形"><SelectValue /></SelectTrigger>
              <SelectContent align="end"><SelectGroup><SelectLabel>上游身形</SelectLabel>{shapeItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectGroup></SelectContent>
            </Select>
          </Field>

          <Field orientation="responsive">
            <FieldContent>
              <FieldTitle>墨色</FieldTitle>
            </FieldContent>
            <Select items={colorItems} value={settings.color} onValueChange={(value) => { if (typeof value === "string") onSettingsChange({ ...settings, color: value as CharacterColor, inkMode: "preset" }) }}>
              <SelectTrigger size="sm" className="w-full sm:w-52" aria-label="选择角色墨色"><SelectValue /></SelectTrigger>
              <SelectContent align="end"><SelectGroup><SelectLabel>上游墨色</SelectLabel>{colorItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectGroup></SelectContent>
            </Select>
          </Field>

          <Field orientation="responsive">
            <FieldContent>
              <FieldTitle>表情预览</FieldTitle>
            </FieldContent>
            <Select items={expressionItems} value={settings.expression} onValueChange={(value) => { if (typeof value === "string") update("expression", value as CharacterExpression) }}>
              <SelectTrigger size="sm" className="w-full sm:w-52" aria-label="选择角色表情"><SelectValue /></SelectTrigger>
              <SelectContent align="end"><SelectGroup><SelectLabel>上游表情</SelectLabel>{expressionItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectGroup></SelectContent>
            </Select>
          </Field>

          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle>指针跟随</FieldTitle>
            </FieldContent>
            <Switch checked={settings.followPointer} onCheckedChange={(checked) => update("followPointer", checked)} aria-label="指针跟随" />
          </Field>

          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle>自动小动作</FieldTitle>
            </FieldContent>
            <Switch checked={settings.autoTricks} onCheckedChange={(checked) => update("autoTricks", checked)} aria-label="自动小动作" />
          </Field>

          <Field orientation="horizontal">
            <FieldContent>
              <FieldTitle>暂停机芯</FieldTitle>
            </FieldContent>
            <Switch checked={settings.paused} onCheckedChange={(checked) => update("paused", checked)} aria-label="暂停机芯" />
          </Field>

          <Field orientation="responsive">
            <FieldContent>
              <FieldTitle>即时动作</FieldTitle>
            </FieldContent>
            <ButtonGroup>
              <Button variant="outline" size="sm" onClick={() => onAction("spin")} disabled={settings.paused || settings.manualHold}><RotateCw data-icon="inline-start" />旋转</Button>
              <Button variant="outline" size="sm" onClick={() => onAction("bounce")} disabled={settings.paused || settings.manualHold}><WandSparkles data-icon="inline-start" />弹跳</Button>
              <Button variant="outline" size="sm" onClick={() => onAction("burst")} disabled={settings.paused || settings.manualHold}><Zap data-icon="inline-start" />粒子</Button>
            </ButtonGroup>
          </Field>
            </FieldGroup>
          </TabsContent>

          <TabsContent value="tuning">
            <CharacterTuningPanel settings={settings} onSettingsChange={onSettingsChange} />
          </TabsContent>
        </Tabs>
      </CardContent>
      <CardFooter className="justify-between gap-3 text-xs text-muted-foreground">
        <span>39 状态 · 25 眼形 · 18 身形</span>
        <Badge variant="outline">web@963b48b</Badge>
      </CardFooter>
    </Card>
  )
}
