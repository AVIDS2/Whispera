import { useEffect, useState } from "react"
import { AudioControls } from "./audio-controls"
import { ChevronDown, Cable, AudioLines } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

export const engines: Record<string,string> = {
  melo: "MeloTTS · 本地",
  moss: "MOSS Nano · 本地",
  m5: "M5-TTS · 本地",
  pocket: "Pocket 中文 · 本地",
  cosy: "CosyVoice 3 · 本地",
  doubao: "豆包 2.0 · 云端",
  "qwen-live": "千问 3.1 Flash · 云端",
}
const styles: Record<string,string> = { natural: "自然", warm: "温柔", bright: "轻快", calm: "沉稳" }
export const modes: Record<string,string> = { auto: "智能判断", full: "全双工", half: "轮流说话" }
export type SpeechSettings = { engine: string; style: string; mode: string; available: Record<string,boolean> }
type DesktopBridge = {
  getSpeechSettings?: () => Promise<SpeechSettings>
  saveSpeechSettings?: (value: SpeechSettings) => Promise<SpeechSettings>
  getBackendConfig?: () => Promise<Record<string, unknown>>
  getLlmConfig?: () => Promise<{ mode?: string; api?: { baseUrl?: string; apiKey?: string; model?: string } } | null>
  setLlmConfig?: (config: unknown) => Promise<unknown>
  getTtsConfig?: () => Promise<Record<string, unknown> | null>
  saveTtsConfig?: (config: unknown) => Promise<unknown>
  getVoiceServicesStatus?: () => Promise<Record<string, unknown> | null>
}

export function desktop(): DesktopBridge {
  return (globalThis as { desktopApp?: DesktopBridge }).desktopApp ?? {}
}

export function RuntimeSettingsPanel({custom,onBuiltins}:{custom:{asr:string;tts:string};onBuiltins:(names:{asr:string;tts:string})=>void}) {
  const [speech, setSpeech] = useState<SpeechSettings | null>(null)
  const [backend, setBackend] = useState<Record<string, unknown> | null>(null)
  const [loading, setLoading] = useState(true)
  const [tts, setTts] = useState<Record<string, unknown> | null>(null)
  const [voiceStatus, setVoiceStatus] = useState<Record<string, unknown> | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  const [baseUrl, setBaseUrl] = useState("")
  const [apiKey, setApiKey] = useState("")
  const [model, setModel] = useState("")
  const [cfgValue, setCfgValue] = useState("")

  useEffect(() => {
    let cancelled = false
    const bridge = desktop()
    void bridge.getSpeechSettings?.().then(value => { if (!cancelled) setSpeech(value) }).catch(() => {})
    void Promise.all([
      bridge.getBackendConfig?.().catch(() => null) ?? null,
      bridge.getLlmConfig?.().catch(() => null) ?? null,
      bridge.getTtsConfig?.().catch(() => null) ?? null,
      bridge.getVoiceServicesStatus?.().catch(() => null) ?? null,
    ]).then(([backendConfig, llmConfig, ttsConfig, services]) => {
      if (cancelled) return
      setBackend(backendConfig ?? null)
      setBaseUrl(llmConfig?.api?.baseUrl ?? "")
      setModel(llmConfig?.api?.model ?? "")
      setApiKey(llmConfig?.api?.apiKey ? "••••••••" : "")
      if (typeof ttsConfig?.cfg_value === "number") setCfgValue(String(ttsConfig.cfg_value))
      setLoading(false)
      setTts(ttsConfig ?? null)
      setVoiceStatus(services ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const bridgeManaged = Boolean(backend?.bridgeManaged)
  const asrMode = String(backend?.asrMode || "—")
  const ttsMode = String(backend?.ttsMode || "—")
  const llmModel = String(backend?.llmModel || "未配置")

  const applyLlm = async () => {
    const bridge = desktop()
    if (!bridge.setLlmConfig) return
    setSaving(true)
    setNotice(null)
    try {
      const nextApi: Record<string, string> = { baseUrl: baseUrl.trim(), model: model.trim() }
      if (apiKey && !apiKey.startsWith("••")) nextApi.apiKey = apiKey
      await bridge.setLlmConfig({ mode: "api", api: nextApi })
      setNotice({ tone: "ok", text: "模型配置已保存，重启语音服务后生效。" })
      setBackend(await bridge.getBackendConfig?.().catch(() => null) ?? null)
    } catch (error) {
      setNotice({ tone: "error", text: `保存失败：${error instanceof Error ? error.message : String(error)}` })
    } finally {
      setSaving(false)
    }
  }

  const applyTts = async () => {
    const bridge = desktop()
    if (!bridge.saveTtsConfig || !tts) return
    setSaving(true)
    setNotice(null)
    try {
      const parsedCfg = Number(cfgValue)
      await bridge.saveTtsConfig({ ...tts, cfg_value: Number.isFinite(parsedCfg) ? parsedCfg : tts.cfg_value })
      setNotice({ tone: "ok", text: "本地 TTS 备用参数已保存。" })
    } catch (error) {
      setNotice({ tone: "error", text: `保存失败：${error instanceof Error ? error.message : String(error)}` })
    } finally {
      setSaving(false)
    }
  }

  const running = Boolean((voiceStatus?.realtime as { managed?: boolean } | undefined)?.managed)
  const streaming = Boolean(backend?.streamingVoice)
  const streamingAsr = streaming && asrMode === "cloud"
  const streamingTts = streaming && ttsMode === "cloud"
  const changeSpeech = async (key: "engine" | "style" | "mode", value: string | null) => {
    if (!value || !speech || saving) return
    setSaving(true)
    try {
      const result = await desktop().saveSpeechSettings?.({ ...speech, [key]: value })
      if (result) {
        setSpeech(result)
        window.dispatchEvent(new CustomEvent("jarvis:speech-settings", {detail: result}))
        setNotice({tone: "ok", text: "下一轮对话生效，当前朗读保持不变。"})
      }
    } catch {
      setNotice({tone: "error", text: "未能切换，请检查引擎配置。"})
    } finally { setSaving(false) }
  }
  const cloud=backend?.profile==="cloud"||backend?.profile==="balanced"
  const configurable = streamingTts && (cloud||Boolean(backend?.localSpeech)) && speech
  const asrName = cloud?"配置识别 API":(streamingAsr ? (backend?.finalAsr ? "X-ASR + SenseVoice" : "本地 · X-ASR") : asrMode === "cloud" ? "云端 · MiMo" : "本地 · SenseVoice")
  const ttsName = cloud?"配置合成 API":(configurable ? engines[configurable.engine] : streamingTts ? (backend?.localSpeech ? "本地 · MeloTTS" : "云端 · Qwen Audio") : ttsMode === "cloud" ? "云端 · MiMo" : "本地 · VoxCPM")
  useEffect(()=>{
    if(backend)onBuiltins({asr:asrName,tts:ttsName})
  },[backend,asrName,ttsName,onBuiltins])
  if (loading) return <p className="pane-note" role="status">正在读取配置…</p>
  if (!backend) return desktop().getBackendConfig ? <p className="pane-note" role="status">本机音频设备暂不可用，请重新打开设置。</p> : null
  const rows = [
    ["对话模型", llmModel],
    ["会话管理", bridgeManaged ? "栖络 · Pi" : "独立运行"],
    ["语音识别", custom.asr || asrName],
    ["语音合成", custom.tts || ttsName],
    ["唤醒词", String(backend.wakeWordPhrase || "未设置")],
  ]

  return (
    <div>
      {configurable && <>
        <h3>声音与打断</h3>
        <div className="option-group">
          {([["engine", "合成引擎", engines], ["style", "语气", styles], ["mode", "对话方式", modes]] as const)
            .filter(([key]) => (!custom.tts&&!cloud) || key === "mode")
            .filter(([key]) => key !== "style" || ["cosy","doubao","qwen-live"].includes(configurable.engine))
            .map(([key, label, items]) => (
              <div className="option-row" key={key}>{label}
                <Select value={configurable[key]} disabled={saving} onValueChange={value => void changeSpeech(key, value)}>
                  <SelectTrigger size="sm" aria-label={label} className="max-w-[72%]">
                    <SelectValue>{items[configurable[key]]}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(items).map(([id, name]) => {
                      const cloud = key === "engine" && ["doubao","qwen-live"].includes(id)
                      if (cloud && (!configurable.available.cloud || backend.profile==="local")) return null
                      const missing = key === "engine" && !configurable.available[id]
                      return <SelectItem key={id} value={id} disabled={missing}>
                        {name}{missing ? (cloud ? " · 缺少密钥" : " · 未安装") : ""}
                      </SelectItem>
                    })}
                  </SelectContent>
                </Select>
              </div>
            ))}
        </div>
        <p className="pane-note">
          {configurable.mode === "auto" ? "插话时先降低音量，确认持续说话后再停止朗读。" :
           configurable.mode === "full" ? "检测到语音即打断，建议戴耳机使用。" : "回复时忽略麦克风输入，仍可手动打断。"}
          {configurable.mode === "auto" && backend.profile!=="cloud" && configurable.available.turn && "已安装本地话轮模型，可辅助区分附和和插话。"}

          {!custom.tts && configurable.engine === "pocket" && "蒸馏实验版，仅适合中文。"}
          {!custom.tts && configurable.engine === "cosy" && "本地实验模型，CPU 合成可能需要几十秒。追求低时延建议选 MeloTTS。"}
          {!custom.tts && ["doubao","qwen-live"].includes(configurable.engine) && "朗读文字将发送给所选云端服务。"}
        </p>
      </>}
      <AudioControls />
      <details className="pane-details api-status"><summary><AudioLines/>运行配置<ChevronDown/></summary>
      {!cloud && !custom.tts && speech?.engine==="moss" && <p className="pane-note">短回复可能切换到 MeloTTS，音色会有差别。</p>}
      <div className="option-group">
        {rows.map(([label, value]) => (
          <div className="option-row" key={label}>{label}<span className="pane-value">{value}</span></div>
        ))}
        <div className="option-row">语音服务<span className="pane-value">
          {running ? "运行中" : "未由桌面端启动"}
        </span></div>
      </div>
      {streaming && <p className="pane-note">
        {cloud?"录音和朗读文本分别发给所配置的识别与合成服务。":custom.asr?"已设置外部转写接口。":"语音在本机转写。"}对话文本与上下文会发送给当前对话模型。
      </p>}
      </details>
      {notice ? (
        <Alert variant={notice.tone === "error" ? "destructive" : "default"}>
          <AlertTitle>{notice.tone === "error" ? "出错了" : "已保存"}</AlertTitle>
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      ) : null}

      {!bridgeManaged && <>
      <details className="pane-details" open={!bridgeManaged}>
        <summary><Cable />独立模型接口<ChevronDown /></summary>
        {bridgeManaged && <p className="pane-note">当前模型由栖络管理。以下配置只在独立运行时生效。</p>}
        <FieldGroup className="gap-3">
          <Field>
            <FieldLabel>接口地址</FieldLabel>
            <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="OpenAI 兼容接口地址" spellCheck={false} disabled={saving} />
          </Field>
          <Field>
            <FieldLabel>API Key</FieldLabel>
            <Input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="仅保存在本机配置" disabled={saving} />
            <FieldDescription>密钥只写入本机配置文件，不进入前端存储。</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>模型 ID</FieldLabel>
            <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="例如 deepseek-v4-flash" spellCheck={false} disabled={saving} />
          </Field>
          <Button size="sm" className="w-full" onClick={() => void applyLlm()} disabled={saving}>
            {saving ? "保存中…" : "应用模型配置"}
          </Button>
        </FieldGroup>
      </details></>}
      {!!tts && !streamingTts && !custom.tts && <details className="pane-details">
        <summary><AudioLines />本地语音合成<ChevronDown /></summary>
        <p className="pane-note">以下参数只对本地 VoxCPM 生效。</p>
        <FieldGroup className="gap-3">
          <Field>
            <FieldLabel>引导强度 CFG</FieldLabel>
            <Input value={cfgValue} onChange={(e) => setCfgValue(e.target.value)} inputMode="decimal" disabled={saving || !tts} />
          </Field>
          <Button size="sm" variant="outline" className="w-full" onClick={() => void applyTts()} disabled={saving || !tts}>
            保存本地 TTS 参数
          </Button>
        </FieldGroup>
      </details>}
    </div>
  )
}
