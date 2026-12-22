import { useCallback, useEffect, useState } from "react"
import {
  BrainCircuit,
  FolderOpen,
  RotateCcw,
  RefreshCw,
  LoaderCircle,
  CheckCircle2,
  TriangleAlert,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldGroup, FieldTitle } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { cn } from "@/lib/utils"
import { realtimeStore } from "@/lib/realtime-store"

type LlmMode = "api" | "local"

type LlmConfig = {
  mode: LlmMode
  baseUrl: string
  apiKey: string
  model: string
  modelPath: string | null
  modelName: string | null
  modelSize: string | null
  bridgeManaged: boolean
}

type TtsOptions = {
  model_version: string
  lora_selection: string | null
  prompt_audio_path: string | null
  prompt_text: string | null
  cfg_value: number
  inference_timesteps: number
  seed: number
}

type LoraModel = { name: string; path: string; default?: boolean }

type AssetsRootInfo = {
  source: string
  resolvedPath: string
  exists: boolean
}

type StatusKind = "idle" | "busy" | "ok" | "error"

const defaultTtsOptions: TtsOptions = {
  model_version: "1.5",
  lora_selection: null,
  prompt_audio_path: null,
  prompt_text: null,
  cfg_value: 2.0,
  inference_timesteps: 10,
  seed: -1,
}

function clampNumber(value: string, fallback: number, min: number, max: number) {
  const parsed = Number(value)
  const safe = Number.isFinite(parsed) ? parsed : fallback
  return Math.max(min, Math.min(max, safe))
}

export function SystemSettingsPanel() {
  const [llm, setLlm] = useState<LlmConfig>({
    mode: "api",
    baseUrl: "",
    apiKey: "",
    model: "",
    modelPath: null,
    modelName: null,
    modelSize: null,
    bridgeManaged: false,
  })
  const [tts, setTts] = useState<TtsOptions>(defaultTtsOptions)
  const [loraModels, setLoraModels] = useState<LoraModel[]>([])
  const [assetsRoot, setAssetsRoot] = useState<AssetsRootInfo | null>(null)
  const [llmStatus, setLlmStatus] = useState<{ kind: StatusKind; text: string }>({ kind: "idle", text: "" })
  const [ttsStatus, setTtsStatus] = useState<{ kind: StatusKind; text: string }>({ kind: "idle", text: "" })
  const [assetsStatus, setAssetsStatus] = useState<{ kind: StatusKind; text: string }>({ kind: "idle", text: "" })

  const desktop = () => (
    globalThis as unknown as {
      desktopApp?: Record<string, (...args: unknown[]) => Promise<unknown>>
    }
  ).desktopApp

  const loadLlm = useCallback(async () => {
    const app = desktop()
    if (!app?.getLlmConfig) return
    try {
      const backend = await app.getBackendConfig() as Record<string, unknown> | undefined
      const config = await app.getLlmConfig() as Record<string, unknown>
      const api = (config.api || {}) as Record<string, unknown>
      const bridgeManaged = Boolean(backend?.bridgeManaged || backend?.bridgeUrl)
      const modelPath = (config.modelPath as string) || null
      let modelName: string | null = null
      let modelSize: string | null = null
      if (modelPath && app.getLlmModelInfo) {
        const info = await app.getLlmModelInfo(modelPath) as { exists: boolean; name?: string | null; size?: string | null }
        if (info.exists) {
          modelName = info.name || null
          modelSize = info.size || null
        }
      }
      setLlm({
        mode: config.mode === "local" ? "local" : "api",
        baseUrl: String(api.baseUrl || ""),
        apiKey: String(api.apiKey || ""),
        model: String(api.model || ""),
        modelPath,
        modelName,
        modelSize,
        bridgeManaged,
      })
      if (bridgeManaged) {
        setLlmStatus({ kind: "ok", text: `由 Agent bridge 固定使用 ${backend?.llmModel || "MiMo"}，以下仅作本机备用配置。` })
      }
    } catch (error) {
      setLlmStatus({ kind: "error", text: `读取模型配置失败：${String(error)}` })
    }
  }, [])

  const loadTts = useCallback(async () => {
    const app = desktop()
    if (!app?.getTtsConfig) return
    try {
      const config = await app.getTtsConfig() as Record<string, unknown>
      setTts({
        model_version: String(config.model_version || "1.5"),
        lora_selection: (config.lora_selection as string) || null,
        prompt_audio_path: (config.prompt_audio_path as string) || null,
        prompt_text: (config.prompt_text as string) || null,
        cfg_value: Number(config.cfg_value ?? 2.0),
        inference_timesteps: Math.round(Number(config.inference_timesteps ?? 10)),
        seed: Math.round(Number(config.seed ?? -1)),
      })
    } catch (error) {
      setTtsStatus({ kind: "error", text: `读取语音配置失败：${String(error)}` })
    }
  }, [])

  const loadLora = useCallback(async () => {
    const app = desktop()
    if (!app?.scanLoraLocal) return
    try {
      const result = await app.scanLoraLocal() as { models?: LoraModel[] }
      setLoraModels(result.models || [])
    } catch {
      setLoraModels([])
    }
  }, [])

  const loadAssetsRoot = useCallback(async () => {
    const app = desktop()
    if (!app?.getAssetsRoot) return
    try {
      const info = await app.getAssetsRoot() as AssetsRootInfo
      setAssetsRoot(info)
      setAssetsStatus({
        kind: info.exists ? "ok" : "error",
        text: info.exists
          ? `当前目录（${info.source === "env" ? "环境变量" : info.source === "config" ? "已选择" : "默认"}）：${info.resolvedPath}`
          : `目录不存在：${info.resolvedPath || "未设置"}`,
      })
    } catch (error) {
      setAssetsStatus({ kind: "error", text: `读取资源目录失败：${String(error)}` })
    }
  }, [])

  useEffect(() => {
    void loadLlm()
    void loadTts()
    void loadLora()
    void loadAssetsRoot()
  }, [loadLlm, loadTts, loadLora, loadAssetsRoot])

  const applyLlm = async () => {
    const app = desktop()
    if (!app?.setLlmConfig) return
    if (llm.bridgeManaged) {
      setLlmStatus({ kind: "idle", text: "当前由 Agent bridge 管理，本机表单不会覆盖运行中的会话。" })
      return
    }
    setLlmStatus({ kind: "busy", text: "正在保存…" })
    try {
      if (llm.mode === "api") {
        if (!llm.baseUrl.trim()) {
          setLlmStatus({ kind: "error", text: "请填写模型接口地址。" })
          return
        }
        if (!llm.model.trim()) {
          setLlmStatus({ kind: "error", text: "请填写模型 ID。" })
          return
        }
        const saved = await app.setLlmConfig({
          mode: "api",
          api: { baseUrl: llm.baseUrl.trim(), apiKey: llm.apiKey.trim(), model: llm.model.trim() },
        }) as boolean
        setLlmStatus({ kind: saved ? "ok" : "error", text: saved ? `API 配置已保存：${llm.model.trim()}，重启会话后生效。` : "保存失败。" })
      } else {
        if (!llm.modelPath) {
          setLlmStatus({ kind: "error", text: "请先选择一个 GGUF 模型文件。" })
          return
        }
        const saved = await app.setLlmConfig({ mode: "local", modelPath: llm.modelPath }) as boolean
        setLlmStatus({ kind: saved ? "ok" : "error", text: saved ? "本地模型配置已保存，重启会话后生效。" : "保存失败。" })
      }
    } catch (error) {
      setLlmStatus({ kind: "error", text: `保存失败：${String(error)}` })
    }
  }

  const browseModel = async () => {
    const app = desktop()
    if (!app?.showModelFileDialog || !app?.getLlmModelInfo) return
    try {
      const result = await app.showModelFileDialog() as { canceled: boolean; filePaths: string[] }
      if (result.canceled || !result.filePaths?.length) return
      const filePath = result.filePaths[0]
      const info = await app.getLlmModelInfo(filePath) as { exists: boolean; name?: string; size?: string }
      if (!info.exists) return
      setLlm((prev) => ({ ...prev, modelPath: filePath, modelName: info.name || null, modelSize: info.size || null }))
    } catch {
      // Dialog closed or failed; keep current state.
    }
  }

  const applyTts = async () => {
    const app = desktop()
    if (!app?.saveTtsConfig) return
    setTtsStatus({ kind: "busy", text: "正在保存…" })
    try {
      const hasReference = Boolean(tts.prompt_audio_path && tts.prompt_text)
      const payload: TtsOptions = {
        ...tts,
        prompt_audio_path: hasReference ? tts.prompt_audio_path : null,
        prompt_text: hasReference ? tts.prompt_text : null,
      }
      const saved = await app.saveTtsConfig(payload) as boolean
      if (!saved) {
        setTtsStatus({ kind: "error", text: "保存失败。" })
        return
      }
      const sent = realtimeStore.configureTts(payload as unknown as Record<string, unknown>)
      setTtsStatus({ kind: "ok", text: sent ? "已保存并推送到当前会话。" : "已保存到本机，下次会话生效。" })
    } catch (error) {
      setTtsStatus({ kind: "error", text: `保存失败：${String(error)}` })
    }
  }

  const browseAudio = async () => {
    const app = desktop()
    if (!app?.showAudioFileDialog) return
    try {
      const result = await app.showAudioFileDialog() as { canceled: boolean; filePaths: string[] }
      if (result.canceled || !result.filePaths?.length) return
      const filePath = result.filePaths[0]
      const fileName = filePath.split(/[\\/]/).pop() || ""
      const stem = fileName.includes(".") ? fileName.slice(0, fileName.lastIndexOf(".")) : fileName
      setTts((prev) => ({ ...prev, prompt_audio_path: filePath, prompt_text: prev.prompt_text || stem }))
    } catch {
      // Dialog closed or failed; keep current state.
    }
  }

  const chooseAssets = async () => {
    const app = desktop()
    if (!app?.chooseAssetsRoot) return
    try {
      const result = await app.chooseAssetsRoot() as { canceled: boolean; path?: string }
      if (result.canceled) return
      await loadAssetsRoot()
      setAssetsStatus({ kind: "ok", text: `已选择：${result.path || "目录"}。服务运行中时需重启生效。` })
    } catch {
      // Dialog closed or failed.
    }
  }

  const resetAssets = async () => {
    const app = desktop()
    if (!app?.clearAssetsRoot) return
    try {
      await app.clearAssetsRoot()
      await loadAssetsRoot()
      setAssetsStatus({ kind: "ok", text: "已恢复默认资源目录。服务运行中时需重启生效。" })
    } catch {
      // Reset failed; keep current state.
    }
  }

  const statusBadge = (status: { kind: StatusKind }) => {
    if (status.kind === "busy") return <LoaderCircle className="size-3 animate-spin" />
    if (status.kind === "ok") return <CheckCircle2 className="size-3 text-emerald-500" />
    if (status.kind === "error") return <TriangleAlert className="size-3 text-destructive" />
    return null
  }

  const statusText = (status: { kind: StatusKind; text: string }) => (
    status.text
      ? (
          <div className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
            {statusBadge(status)}
            <span>{status.text}</span>
          </div>
        )
      : null
  )

  return (
    <FieldGroup className="gap-6">
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BrainCircuit className="size-4 text-primary" />
            <h3 className="text-sm font-semibold">模型与推理</h3>
          </div>
          <Badge variant="outline" className="text-[10px]">
            {llm.bridgeManaged ? "Bridge 托管" : llm.mode === "api" ? "云端 API" : "本地 GGUF"}
          </Badge>
        </div>

        <Field>
          <FieldContent>
            <FieldTitle>运行方式</FieldTitle>
            <FieldDescription>{llm.bridgeManaged ? "Agent bridge 接管中，以下值仅作本机备用。" : "云端 API 或本地 GGUF 模型推理。"}</FieldDescription>
          </FieldContent>
          <div className="flex w-fit rounded-lg border border-input p-0.5">
            {(["api", "local"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                disabled={llm.bridgeManaged}
                onClick={() => setLlm((prev) => ({ ...prev, mode }))}
                className={cn(
                  "rounded-md px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50",
                  llm.mode === mode ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {mode === "api" ? "云端 API" : "本地模型"}
              </button>
            ))}
          </div>
        </Field>

        {llm.mode === "api" ? (
          <FieldGroup className="gap-3">
            <Field>
              <FieldContent><FieldTitle>模型接口地址</FieldTitle></FieldContent>
              <Input value={llm.baseUrl} onChange={(e) => setLlm((prev) => ({ ...prev, baseUrl: e.target.value }))} placeholder="OpenAI 兼容接口地址" spellCheck={false} autoComplete="off" readOnly={llm.bridgeManaged} />
            </Field>
            <Field>
              <FieldContent><FieldTitle>API Key</FieldTitle></FieldContent>
              <Input type="password" value={llm.apiKey} onChange={(e) => setLlm((prev) => ({ ...prev, apiKey: e.target.value }))} placeholder="仅保存在本机配置" spellCheck={false} autoComplete="off" readOnly={llm.bridgeManaged} />
            </Field>
            <Field>
              <FieldContent><FieldTitle>模型 ID</FieldTitle></FieldContent>
              <Input value={llm.model} onChange={(e) => setLlm((prev) => ({ ...prev, model: e.target.value }))} placeholder="例如 mimo-v2.6-flash" spellCheck={false} autoComplete="off" readOnly={llm.bridgeManaged} />
            </Field>
          </FieldGroup>
        ) : (
          <Field>
            <FieldContent>
              <FieldTitle>本地 GGUF 模型</FieldTitle>
              <FieldDescription>
                {llm.modelName ? `已选择：${llm.modelName}${llm.modelSize ? `（${llm.modelSize}）` : ""}` : "未选择模型文件。"}
              </FieldDescription>
            </FieldContent>
            <Button variant="outline" size="sm" onClick={() => void browseModel()}>
              <FolderOpen data-icon="inline-start" />浏览
            </Button>
          </Field>
        )}

        <Button size="sm" onClick={() => void applyLlm()} disabled={llm.bridgeManaged}>应用模型配置</Button>
        {statusText(llmStatus)}
      </section>

      <section className="flex flex-col gap-3 border-t border-border/40 pt-5">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">语音输出（TTS）</h3>
          <Badge variant="outline" className="text-[10px]">本地备用</Badge>
        </div>

        <Field>
          <FieldContent><FieldTitle>本地 TTS 模型</FieldTitle></FieldContent>
          <Select
            items={[{ label: "VoxCPM 1.5（约 6 GB）", value: "1.5" }, { label: "VoxCPM 2（约 9 GB）", value: "2" }]}
            value={tts.model_version}
            onValueChange={(value) => { if (typeof value === "string") setTts((prev) => ({ ...prev, model_version: value })) }}
          >
            <SelectTrigger size="sm" className="w-full" aria-label="本地 TTS 模型版本"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="1.5">VoxCPM 1.5（约 6 GB）</SelectItem>
              <SelectItem value="2">VoxCPM 2（约 9 GB）</SelectItem>
            </SelectContent>
          </Select>
        </Field>

        <Field>
          <FieldContent><FieldTitle>本地音色（LoRA）</FieldTitle></FieldContent>
          <div className="flex items-center gap-2">
            <Select
              items={loraModels.map((m) => ({ label: m.name, value: m.path }))}
              value={tts.lora_selection ?? ""}
              onValueChange={(value) => setTts((prev) => ({ ...prev, lora_selection: (value as string) || null }))}
            >
              <SelectTrigger size="sm" className="w-full" aria-label="选择本地音色">
                <SelectValue>{tts.lora_selection ? loraModels.find((m) => m.path === tts.lora_selection)?.name || "已选音色" : "默认音色"}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">默认音色</SelectItem>
                {loraModels.map((m) => <SelectItem key={m.path} value={m.path}>{m.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button variant="outline" size="icon" className="size-8 shrink-0" onClick={() => void loadLora()} title="刷新音色目录">
              <RefreshCw className="size-3.5" />
            </Button>
          </div>
        </Field>

        <Field>
          <FieldContent>
            <FieldTitle>参考音频</FieldTitle>
            <FieldDescription>{tts.prompt_audio_path || "可选：选择本地 wav / mp3 文件"}</FieldDescription>
          </FieldContent>
          <Button variant="outline" size="sm" onClick={() => void browseAudio()}>
            <FolderOpen data-icon="inline-start" />浏览
          </Button>
        </Field>

        <Field>
          <FieldContent><FieldTitle>参考音频文本</FieldTitle></FieldContent>
          <Input value={tts.prompt_text ?? ""} onChange={(e) => setTts((prev) => ({ ...prev, prompt_text: e.target.value }))} placeholder="使用参考音频时填写对应文本" />
        </Field>

        <div className="grid grid-cols-3 gap-2">
          <Field>
            <FieldContent><FieldTitle className="text-xs">引导强度 CFG</FieldTitle></FieldContent>
            <Input
              type="number" min={0.1} max={10} step={0.1} value={tts.cfg_value}
              onChange={(e) => setTts((prev) => ({ ...prev, cfg_value: clampNumber(e.target.value, 2.0, 0.1, 10) }))}
            />
          </Field>
          <Field>
            <FieldContent><FieldTitle className="text-xs">推理步数</FieldTitle></FieldContent>
            <Input
              type="number" min={1} max={100} value={tts.inference_timesteps}
              onChange={(e) => setTts((prev) => ({ ...prev, inference_timesteps: Math.round(clampNumber(e.target.value, 10, 1, 100)) }))}
            />
          </Field>
          <Field>
            <FieldContent><FieldTitle className="text-xs">随机种子</FieldTitle></FieldContent>
            <Input
              type="number" step={1} value={tts.seed}
              onChange={(e) => setTts((prev) => ({ ...prev, seed: Math.round(clampNumber(e.target.value, -1, -1, 2 ** 31)) }))}
            />
          </Field>
        </div>

        <Button size="sm" onClick={() => void applyTts()}>保存语音配置</Button>
        {statusText(ttsStatus)}
      </section>

      <section className="flex flex-col gap-3 border-t border-border/40 pt-5">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold">本地资源目录</h3>
          <Badge variant="outline" className="text-[10px]">可选</Badge>
        </div>
        <Field>
          <FieldContent>
            <FieldTitle>资源文件夹</FieldTitle>
            <FieldDescription className="break-all">{assetsRoot?.resolvedPath || "默认使用程序目录下的 assets"}</FieldDescription>
          </FieldContent>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => void chooseAssets()} disabled={assetsRoot?.source === "env"}>
              <FolderOpen data-icon="inline-start" />浏览
            </Button>
            <Button variant="ghost" size="icon" className="size-8" onClick={() => void resetAssets()} disabled={assetsRoot?.source === "env"} title="恢复默认目录">
              <RotateCcw className="size-3.5" />
            </Button>
          </div>
        </Field>
        {statusText(assetsStatus)}
      </section>
    </FieldGroup>
  )
}
