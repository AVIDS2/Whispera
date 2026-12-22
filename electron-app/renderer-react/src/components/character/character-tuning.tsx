import { RotateCcw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldGroup, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Slider } from "@/components/ui/slider"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

import type { CharacterInkMode, CharacterSettings } from "@/components/character/character-settings"

function sliderValue(value: number | readonly number[]) {
  const next = Array.isArray(value) ? value[0] : value
  return typeof next === "number" && Number.isFinite(next) ? next : 0
}

function TuneSlider({
  label,
  value,
  min,
  max,
  step,
  suffix = "°",
  disabled = false,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  suffix?: string
  disabled?: boolean
  onChange: (value: number) => void
}) {
  return (
    <Field data-disabled={disabled || undefined}>
      <div className="flex items-center justify-between gap-3">
        <FieldTitle className="text-xs">{label}</FieldTitle>
        <output className="text-xs tabular-nums text-muted-foreground">{value}{suffix}</output>
      </div>
      <Slider
        aria-label={label}
        value={[value]}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onValueChange={(next) => onChange(sliderValue(next))}
      />
    </Field>
  )
}

export function CharacterTuningPanel({
  settings,
  onSettingsChange,
}: {
  settings: CharacterSettings
  onSettingsChange: (settings: CharacterSettings) => void
}) {
  const update = <Key extends keyof CharacterSettings>(key: Key, value: CharacterSettings[Key]) => {
    onSettingsChange({ ...settings, [key]: value })
  }

  const updatePose = (key: keyof CharacterSettings["pose"], value: number) => {
    onSettingsChange({ ...settings, pose: { ...settings.pose, [key]: value } })
  }

  const updateOffset = (key: keyof CharacterSettings["offset"], value: number) => {
    onSettingsChange({ ...settings, offset: { ...settings.offset, [key]: value } })
  }

  const resetTuning = () => {
    onSettingsChange({
      ...settings,
      manualHold: false,
      pose: { turn: 17, tilt: -14, roll: 29 },
      offset: { tx: 0, ty: 0, spin: 0 },
      inkMode: "preset",
    })
  }

  const setInkMode = (value: string[]) => {
    if (settings.color === "cosmic") return
    const mode = value[0]
    if (mode === "preset" || mode === "linear" || mode === "radial") {
      update("inkMode", mode as CharacterInkMode)
    }
  }

  const manualDisabled = !settings.manualHold || settings.paused

  return (
    <FieldGroup className="gap-6">
      <Field orientation="horizontal">
        <FieldContent>
          <FieldTitle>手动姿态</FieldTitle>
        </FieldContent>
        <Switch checked={settings.manualHold} onCheckedChange={(checked) => update("manualHold", checked)} aria-label="手动姿态" />
      </Field>

      <FieldGroup className="gap-4">
        <TuneSlider label="左右转向" value={settings.pose.turn} min={-90} max={90} step={1} disabled={manualDisabled} onChange={(value) => updatePose("turn", value)} />
        <TuneSlider label="上下俯仰" value={settings.pose.tilt} min={-90} max={90} step={1} disabled={manualDisabled} onChange={(value) => updatePose("tilt", value)} />
        <TuneSlider label="头部滚转" value={settings.pose.roll} min={-90} max={90} step={1} disabled={manualDisabled} onChange={(value) => updatePose("roll", value)} />
      </FieldGroup>

      <FieldGroup className="gap-4">
        <TuneSlider label="水平位移" value={settings.offset.tx} min={-90} max={90} step={1} suffix="" disabled={manualDisabled} onChange={(value) => updateOffset("tx", value)} />
        <TuneSlider label="垂直位移" value={settings.offset.ty} min={-90} max={90} step={1} suffix="" disabled={manualDisabled} onChange={(value) => updateOffset("ty", value)} />
        <TuneSlider label="身体旋转" value={settings.offset.spin} min={-180} max={180} step={1} disabled={manualDisabled} onChange={(value) => updateOffset("spin", value)} />
      </FieldGroup>

      <Field orientation="responsive">
        <FieldContent>
          <FieldTitle>配色模式</FieldTitle>
        </FieldContent>
        <ToggleGroup value={[settings.inkMode]} onValueChange={setInkMode} disabled={settings.color === "cosmic"} variant="outline" size="sm" aria-label="配色模式">
          <ToggleGroupItem value="preset" aria-label="预设配色">预设</ToggleGroupItem>
          <ToggleGroupItem value="linear" aria-label="线性渐变墨色">线性</ToggleGroupItem>
          <ToggleGroupItem value="radial" aria-label="径向渐变墨色">径向</ToggleGroupItem>
        </ToggleGroup>
      </Field>

      {settings.color === "cosmic" && <p className="pane-note">选择星云以外的配色，即可自定义渐变。</p>}
      {settings.inkMode !== "preset" && (
        <FieldGroup className="gap-4 rounded-lg border border-dashed p-3">
          <Field orientation="responsive">
            <FieldContent>
              <FieldTitle>渐变起点</FieldTitle>
            </FieldContent>
            <Input type="color" value={settings.inkFrom} onChange={(event) => update("inkFrom", event.target.value)} aria-label="渐变起点颜色" className="h-8 w-full cursor-pointer p-1 sm:w-20" />
          </Field>
          <Field orientation="responsive">
            <FieldContent>
              <FieldTitle>渐变终点</FieldTitle>
            </FieldContent>
            <Input type="color" value={settings.inkTo} onChange={(event) => update("inkTo", event.target.value)} aria-label="渐变终点颜色" className="h-8 w-full cursor-pointer p-1 sm:w-20" />
          </Field>
          {settings.inkMode === "linear" && (
            <TuneSlider label="渐变角度" value={settings.inkAngle} min={0} max={360} step={1} onChange={(value) => update("inkAngle", value)} />
          )}
        </FieldGroup>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button variant="outline" size="sm" onClick={resetTuning}>
          <RotateCcw data-icon="inline-start" />恢复默认姿态与配色模式
        </Button>
      </div>

      <div className="sr-only" aria-live="polite">
        {settings.paused ? "机芯已暂停" : settings.manualHold ? "手动姿态已启用" : "机芯跟随实时状态"}
      </div>
    </FieldGroup>
  )
}
