import { useEffect, useState } from "react"
import { LoaderCircle } from "lucide-react"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { JarvisLogo } from "@/components/ui/jarvis-logo"
import {
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item"
import { Separator } from "@/components/ui/separator"
import { cn } from "@/lib/utils"

type DesktopBridge = {
  getBackendConfig?: () => Promise<Record<string, unknown>>
  getLlmConfig?: () => Promise<{ mode?: string; api?: { baseUrl?: string; apiKey?: string; model?: string } } | null>
  setLlmConfig?: (config: unknown) => Promise<unknown>
  getTtsConfig?: () => Promise<Record<string, unknown> | null>
  saveTtsConfig?: (config: unknown) => Promise<unknown>
  getVoiceServicesStatus?: () => Promise<Record<string, unknown> | null>
}

function desktop(): DesktopBridge {
  return (globalThis as { desktopApp?: DesktopBridge }).desktopApp ?? {}
}

type LinkRow = { label: string; value: string; tone: "ok" | "muted" | "warn" }

function LinkStatus({ rows }: { rows: LinkRow[] }) {
  return (
    <ItemGroup className="gap-1.5">
      {rows.map((row) => (
        <Item key={row.label} size="sm" variant="outline" className="py-1.5">
          <ItemContent>
            <ItemTitle className="font-medium">{row.label}</ItemTitle>
          </ItemContent>
          <ItemMedia>
            <span
              className={cn(
                "text-xs tabular-nums",
                row.tone === "ok" && "text-foreground",
                row.tone === "muted" && "text-muted-foreground",
                row.tone === "warn" && "text-amber-600 dark:text-amber-400",
              )}
            >
              {row.value}
            </span>
          </ItemMedia>
        </Item>
      ))}
    </ItemGroup>
  )
}

export function RuntimeSettingsPanel() {
  const [backend, setBackend] = useState<Record<string, unknown> | null>(null)
  const [llm, setLlm] = useState<{ mode?: string; api?: { baseUrl?: string; apiKey?: string; model?: string } } | null>(null)
  const [tts, setTts] = useState<Record<string, unknown> | null>(null)
  const [voiceStatus, setVoiceStatus] = useState<Record<string, unknown> | null>(null)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    const bridge = desktop()
    void Promise.all([
      bridge.getBackendConfig?.().catch(() => null) ?? null,
      bridge.getLlmConfig?.().catch(() => null) ?? null,
      bridge.getTtsConfig?.().catch(() => null) ?? null,
      bridge.getVoiceServicesStatus?.().catch(() => null) ?? null,
    ]).then(([backendConfig, llmConfig, ttsConfig, services]) => {
      if (cancelled) return
      setBackend(backendConfig ?? null)
      setLlm(llmConfig ?? null)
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

  const [baseUrl, setBaseUrl] = useState("")
  const [apiKey, setApiKey] = useState("")
  const [model, setModel] = useState("")
  const [cfgValue, setCfgValue] = useState("")

  useEffect(() => {
    if (llm) {
      setBaseUrl(llm.api?.baseUrl ?? "")
      setModel(llm.api?.model ?? "")
      // The key is write-only from the user's perspective; keep whatever the
      // main process already holds unless a new one is typed.
      setApiKey(llm.api?.apiKey ? "••••••••" : "")
    }
    if (tts && typeof tts.cfg_value === "number") setCfgValue(String(tts.cfg_value))
  }, [llm, tts])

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

  const running = Boolean(voiceStatus?.running)

  return (
    <div className="flex flex-col gap-5">
      <section>
        <p className="mb-2 text-[10px] font-semibold tracking-widest text-muted-foreground/70 uppercase">运行链路</p>
        <LinkStatus
          rows={[
            { label: "Agent 桥接", value: bridgeManaged ? `bridge · ${String(backend?.bridgeUrl || "")}` : "未接入 bridge", tone: bridgeManaged ? "ok" : "warn" },
            { label: "模型", value: llmModel, tone: "ok" },
            { label: "LLM 模式", value: String(backend?.llmMode || "—"), tone: "muted" },
            { label: "ASR", value: asrMode === "cloud" ? "云端 MiMo" : `本地 · ${asrMode}`, tone: "muted" },
            { label: "TTS", value: ttsMode === "cloud" ? "云端 MiMo" : `本地 · ${ttsMode}`, tone: "muted" },
            { label: "唤醒词", value: String(backend?.wakeWordPhrase || "—"), tone: "muted" },
            { label: "语音服务", value: running ? "运行中" : "未启动", tone: running ? "ok" : "warn" },
          ]}
        />
        <p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">
          {bridgeManaged
            ? "当前由 Jarvis Pi bridge 独占会话与模型调用；下方 API 配置仅对脱离 bridge 的独立运行生效。"
            : "未检测到 bridge，实时对话将直接使用下方 API 配置。"}
        </p>
      </section>

      {notice ? (
        <Alert variant={notice.tone === "error" ? "destructive" : "default"}>
          <AlertTitle>{notice.tone === "error" ? "出错了" : "已保存"}</AlertTitle>
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      ) : null}

      <section>
        <p className="mb-2 text-[10px] font-semibold tracking-widest text-muted-foreground/70 uppercase">模型接口（独立运行时生效）</p>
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
      </section>

      <Separator />

      <section>
        <p className="mb-2 text-[10px] font-semibold tracking-widest text-muted-foreground/70 uppercase">本地 TTS 备用参数</p>
        <p className="mb-3 text-[11px] leading-relaxed text-muted-foreground">
          云端 MiMo TTS 的音色由 bridge 的 set_tts_voice 工具管理；此处参数仅在本地 VoxCPM 备用链路上生效。
        </p>
        <FieldGroup className="gap-3">
          <Field>
            <FieldLabel>引导强度 CFG</FieldLabel>
            <Input value={cfgValue} onChange={(e) => setCfgValue(e.target.value)} inputMode="decimal" disabled={saving || !tts} />
          </Field>
          <Button size="sm" variant="outline" className="w-full" onClick={() => void applyTts()} disabled={saving || !tts}>
            保存本地 TTS 参数
          </Button>
        </FieldGroup>
      </section>

      <div className="flex items-center gap-2 text-[10px] text-muted-foreground/60">
        <JarvisLogo className="size-3" />
        <span>配置读写走 Electron 主进程 IPC，刷新界面不会丢失。</span>
        {saving ? <LoaderCircle className="size-3 animate-spin" /> : null}
        <Badge variant="outline" className="ml-auto text-[9px]">{String(backend?.httpBase || "8111")}</Badge>
      </div>
    </div>
  )
}
