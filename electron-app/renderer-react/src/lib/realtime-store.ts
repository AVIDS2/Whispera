import { useSyncExternalStore } from "react"

export type MessageRole = "user" | "assistant" | "system"

export type ConversationMessage = {
  id: string
  role: MessageRole
  text: string
  createdAt: number
  streaming?: boolean
  error?: boolean
}

export type BackendConfig = {
  httpBase: string
  wsUrl: string
  bridgeUrl: string
  asrMode: string
  ttsMode: string
  llmMode: string
  llmModel: string
  wakeWordPhrase: string
  assistantName: string
}

export type RuntimeState = {
  appVersion: string
  sessionId: string
  backend: BackendConfig
  connection: "booting" | "offline" | "connecting" | "live" | "error"
  phase: "idle" | "listening" | "asr" | "thinking" | "speaking" | "sleeping" | "error"
  visualState: string
  sleeping: boolean
  serviceReady: boolean
  micReady: boolean
  messages: ConversationMessage[]
  error: string
}

type VoiceEvent = {
  type?: string
  [key: string]: unknown
}

type DesktopApp = {
  getInfo?: () => Promise<{ version?: string }>
  getBackendConfig?: () => Promise<Partial<BackendConfig>>
  getJarvisSessionId?: () => Promise<string | null>
  setJarvisSessionId?: (sessionId: string) => Promise<unknown>
  startVoiceServices?: (ttsOptions?: Record<string, unknown>) => Promise<{ backend?: Partial<BackendConfig> }>
  getVoiceServicesStatus?: () => Promise<{ running?: boolean }>
  setVoiceSleeping?: (sleeping: boolean) => Promise<{ sleeping?: boolean }>
  onVoiceServicesEvent?: (callback: (event: VoiceEvent) => void) => () => void
}

type DesktopWindow = {
  minimize?: () => Promise<unknown>
  toggleMaximize?: () => Promise<unknown>
  close?: () => Promise<unknown>
}

declare global {
  interface Window {
    desktopApp?: DesktopApp
    desktopWindow?: DesktopWindow
    __ttsAudioAnalyser?: AnalyserNode | null
  }
}

const SESSION_KEY = "jarvis.realtime.session-id"
const SAMPLE_RATE = 16_000

const emptyBackend: BackendConfig = {
  httpBase: "http://127.0.0.1:8111",
  wsUrl: "ws://127.0.0.1:8111/ws/realtime",
  bridgeUrl: "",
  asrMode: "cloud",
  ttsMode: "cloud",
  llmMode: "bridge",
  llmModel: "mimo-v2.5",
  wakeWordPhrase: "小爱同学",
  assistantName: "实时语音助手",
}

const initialState: RuntimeState = {
  appVersion: "开发预览",
  sessionId: "",
  backend: emptyBackend,
  connection: "booting",
  phase: "idle",
  visualState: "idle",
  sleeping: false,
  serviceReady: false,
  micReady: false,
  messages: [],
  error: "",
}

function makeSessionId() {
  const randomId = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)
  return `jarvis-${randomId}`
}

function sessionIdFromStorage() {
  const stored = globalThis.localStorage?.getItem(SESSION_KEY)
  return stored && /^jarvis-[A-Za-z0-9._-]+$/.test(stored) ? stored : makeSessionId()
}

function mergeBackend(config?: Partial<BackendConfig>): BackendConfig {
  return {
    ...emptyBackend,
    ...config,
    httpBase: String(config?.httpBase || emptyBackend.httpBase).replace(/\/+$/, ""),
    wsUrl: String(config?.wsUrl || emptyBackend.wsUrl),
    bridgeUrl: String(config?.bridgeUrl || "").replace(/\/+$/, ""),
  }
}

function decodeBase64PcmF32(data: string) {
  const binary = globalThis.atob(data || "")
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return new Float32Array(bytes.buffer)
}

function resamplePcm(samples: Float32Array, inputRate: number, outputRate: number) {
  if (!samples.length || inputRate === outputRate) return samples
  const outputLength = Math.max(1, Math.round(samples.length * outputRate / inputRate))
  const output = new Float32Array(outputLength)
  const ratio = inputRate / outputRate
  for (let index = 0; index < outputLength; index += 1) {
    const sourceIndex = index * ratio
    const left = Math.min(Math.floor(sourceIndex), samples.length - 1)
    const right = Math.min(left + 1, samples.length - 1)
    const fraction = sourceIndex - left
    output[index] = samples[left] + (samples[right] - samples[left]) * fraction
  }
  return output
}

class RealtimeStore {
  private state: RuntimeState = initialState
  private listeners = new Set<() => void>()
  private bootstrapPromise: Promise<void> | null = null
  private ws: WebSocket | null = null
  private micStream: MediaStream | null = null
  private micContext: AudioContext | null = null
  private micSource: MediaStreamAudioSourceNode | null = null
  private micProcessor: ScriptProcessorNode | null = null
  private playbackContext: AudioContext | null = null
  private playbackAnalyser: AnalyserNode | null = null
  private playbackNextTime = 0
  private playbackSources = new Set<AudioBufferSourceNode>()
  private currentUserId: string | null = null
  private currentAssistantId: string | null = null
  private servicesUnsubscribe: (() => void) | null = null

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = () => this.state

  getServerSnapshot = () => initialState

  private update(patch: Partial<RuntimeState>) {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  private appendMessage(role: MessageRole, text: string, options: Pick<ConversationMessage, "streaming" | "error"> = {}) {
    const message: ConversationMessage = {
      id: `${role}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role,
      text,
      createdAt: Date.now(),
      ...options,
    }
    this.update({ messages: [...this.state.messages, message].slice(-120) })
    return message.id
  }

  private updateMessage(id: string | null, patch: Partial<ConversationMessage>) {
    if (!id) return
    const messages = this.state.messages.map((message) => message.id === id ? { ...message, ...patch } : message)
    this.update({ messages })
  }

  private ensureSessionId() {
    const sessionId = sessionIdFromStorage()
    globalThis.localStorage?.setItem(SESSION_KEY, sessionId)
    void window.desktopApp?.setJarvisSessionId?.(sessionId)
    if (this.state.sessionId !== sessionId) this.update({ sessionId })
    return sessionId
  }

  async bootstrap() {
    if (this.bootstrapPromise) return this.bootstrapPromise
    this.bootstrapPromise = (async () => {
      const desktop = window.desktopApp
      const [infoResult, config, storedSession] = await Promise.all([
        desktop?.getInfo?.().catch(() => ({})) ?? Promise.resolve({}),
        desktop?.getBackendConfig?.().catch(() => ({})) ?? Promise.resolve({}),
        desktop?.getJarvisSessionId?.().catch(() => null) ?? Promise.resolve(null),
      ])
      const info = infoResult as { version?: string }
      const sessionId = storedSession && /^jarvis-[A-Za-z0-9._-]+$/.test(storedSession)
        ? storedSession
        : this.ensureSessionId()
      globalThis.localStorage?.setItem(SESSION_KEY, sessionId)
      this.update({
        appVersion: info.version ? `v${info.version}` : "开发预览",
        backend: mergeBackend(config),
        sessionId,
        connection: "offline",
        error: "",
      })
      this.servicesUnsubscribe = desktop?.onVoiceServicesEvent?.((event) => {
        if (event.type === "process.output" || event.type === "warmup.begin") {
          this.update({ serviceReady: false })
        }
        if (event.type === "warmup.completed") this.update({ serviceReady: true })
      }) ?? null
    })().catch((error) => {
      this.update({ connection: "error", error: String(error instanceof Error ? error.message : error) })
    })
    return this.bootstrapPromise
  }

  private async ensurePlayback() {
    if (!this.playbackContext || this.playbackContext.state === "closed") {
      this.playbackContext = new AudioContext()
      this.playbackAnalyser = this.playbackContext.createAnalyser()
      this.playbackAnalyser.fftSize = 256
      this.playbackAnalyser.smoothingTimeConstant = 0.82
      this.playbackAnalyser.connect(this.playbackContext.destination)
      window.__ttsAudioAnalyser = this.playbackAnalyser
      this.playbackNextTime = 0
    }
    if (this.playbackContext.state === "suspended") await this.playbackContext.resume()
  }

  private async ensureMicrophone() {
    if (this.micStream && this.micContext && this.micProcessor && this.micSource) return
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    const context = new AudioContext({ sampleRate: SAMPLE_RATE })
    await context.resume()
    const source = context.createMediaStreamSource(stream)
    const processor = context.createScriptProcessor(4096, 1, 1)
    processor.onaudioprocess = (event) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
      const input = event.inputBuffer.getChannelData(0)
      const samples = resamplePcm(input, context.sampleRate, SAMPLE_RATE)
      const pcm = new Int16Array(samples.length)
      for (let index = 0; index < samples.length; index += 1) {
        const sample = Math.max(-1, Math.min(1, samples[index]))
        pcm[index] = sample < 0 ? sample * 32768 : sample * 32767
      }
      this.ws.send(pcm.buffer)
    }
    source.connect(processor)
    processor.connect(context.destination)
    this.micStream = stream
    this.micContext = context
    this.micSource = source
    this.micProcessor = processor
    this.update({ micReady: true })
  }

  async connect(withMicrophone = true) {
    await this.bootstrap()
    if (this.ws?.readyState === WebSocket.OPEN) {
      if (withMicrophone) await this.ensureMicrophone()
      return
    }
    this.update({ connection: "connecting", error: "", phase: "idle" })
    try {
      await this.ensurePlayback()
      const started = await window.desktopApp?.startVoiceServices?.({})
      if (started?.backend) this.update({ backend: mergeBackend({ ...this.state.backend, ...started.backend }) })
      if (withMicrophone) await this.ensureMicrophone()
      const socket = new WebSocket(this.state.backend.wsUrl)
      this.ws = socket
      socket.binaryType = "arraybuffer"
      socket.onopen = () => {
        this.update({ connection: "live", serviceReady: true, phase: "listening" })
        socket.send(JSON.stringify({
          type: "session.start",
          client: "electron-react-shell",
          session_id: this.state.sessionId || this.ensureSessionId(),
          tts_options: {},
          logging_enabled: false,
        }))
      }
      socket.onmessage = (event) => {
        if (typeof event.data !== "string") return
        try { this.handleMessage(JSON.parse(event.data) as VoiceEvent) } catch (error) {
          this.update({ connection: "error", error: String(error) })
        }
      }
      socket.onerror = () => this.update({ connection: "error", error: "实时通道连接失败" })
      socket.onclose = () => {
        if (this.ws !== socket) return
        this.ws = null
        this.stopPlayback()
        void this.releaseMicrophone()
        this.update({ connection: "offline", phase: "idle", micReady: false })
      }
    } catch (error) {
      this.update({ connection: "error", error: String(error instanceof Error ? error.message : error), phase: "error" })
      await this.releaseMicrophone()
    }
  }

  private handleMessage(message: VoiceEvent) {
    const type = String(message.type || "")
    switch (type) {
      case "session.ready":
      case "server.ready":
        this.update({ connection: "live", serviceReady: true, phase: this.state.sleeping ? "sleeping" : "listening", error: "" })
        break
      case "vad":
        if (message.speaking) {
          if (this.state.phase === "speaking" || this.state.phase === "thinking") this.interrupt()
          this.update({ phase: "listening", visualState: "listening" })
        }
        break
      case "asr.started":
        this.currentUserId = this.appendMessage("user", "正在识别…", { streaming: true })
        this.update({ phase: "asr", visualState: "dictating" })
        break
      case "asr.completed":
      case "user_text":
        this.updateMessage(this.currentUserId, { text: String(message.text || ""), streaming: false })
        this.update({ phase: "thinking", visualState: "thinking" })
        break
      case "assistant.started":
      case "generating":
        this.currentAssistantId = this.appendMessage("assistant", "", { streaming: true })
        this.update({ phase: "thinking", visualState: "thinking" })
        break
      case "assistant.delta":
        if (!this.currentAssistantId) this.currentAssistantId = this.appendMessage("assistant", "", { streaming: true })
        this.updateMessage(this.currentAssistantId, { text: `${this.state.messages.find((item) => item.id === this.currentAssistantId)?.text || ""}${String(message.text || "")}` })
        break
      case "text":
        if (!this.currentAssistantId) this.currentAssistantId = this.appendMessage("assistant", "", { streaming: true })
        this.updateMessage(this.currentAssistantId, { text: `${this.state.messages.find((item) => item.id === this.currentAssistantId)?.text || ""}${String(message.content || "")}` })
        break
      case "assistant.audio.start":
        this.update({ phase: "speaking", visualState: "speaking" })
        break
      case "assistant.audio.chunk":
        void this.playChunk(String(message.data || ""), Number(message.sample_rate || 44_100))
        break
      case "assistant.audio.completed":
        if (message.interrupted) this.stopPlayback()
        break
      case "assistant.completed":
      case "done":
        this.updateMessage(this.currentAssistantId, { streaming: false, text: String(message.text || this.state.messages.find((item) => item.id === this.currentAssistantId)?.text || "") })
        this.update({ phase: this.playbackSources.size ? "speaking" : "listening", visualState: this.playbackSources.size ? "speaking" : "idle" })
        break
      case "assistant.sleep_state":
        this.update({ sleeping: Boolean(message.sleeping), phase: message.sleeping ? "sleeping" : "listening", visualState: message.sleeping ? "sleeping" : "waking" })
        break
      case "assistant.awake":
        this.update({ sleeping: false, phase: "listening", visualState: "waking" })
        break
      case "visual.state":
        {
          const mode = String(message.mode || message.state || "idle")
          this.update({ visualState: mode })
          window.dispatchEvent(new CustomEvent("whispera:orb-state", { detail: { ...message, mode } }))
        }
        break
      case "assistant.error":
      case "asr.error":
      case "error":
        this.update({ connection: "error", phase: "error", visualState: "error", error: String(message.message || "实时服务返回错误") })
        break
      default:
        break
    }
  }

  sendText(text: string) {
    const normalized = text.trim()
    if (!normalized || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    this.currentUserId = this.appendMessage("user", normalized)
    this.currentAssistantId = null
    this.update({ phase: "thinking", visualState: "sending" })
    this.ws.send(JSON.stringify({ type: "text.input", text: normalized, tts_options: {} }))
    return true
  }

  interrupt() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    this.stopPlayback()
    this.ws.send(JSON.stringify({ type: "interrupt", request_id: `react-${Date.now()}` }))
    return true
  }

  async setSleeping(sleeping: boolean) {
    try {
      await window.desktopApp?.setVoiceSleeping?.(sleeping)
      this.update({ sleeping, phase: sleeping ? "sleeping" : "listening", visualState: sleeping ? "sleeping" : "waking", error: "" })
    } catch (error) {
      this.update({ connection: "error", phase: "error", visualState: "error", error: String(error instanceof Error ? error.message : error) })
    }
  }

  private async playChunk(data: string, sampleRate: number) {
    if (!data) return
    await this.ensurePlayback()
    if (!this.playbackContext) return
    const pcm = decodeBase64PcmF32(data)
    if (!pcm.length) return
    const buffer = this.playbackContext.createBuffer(1, pcm.length, sampleRate)
    buffer.copyToChannel(pcm, 0)
    const source = this.playbackContext.createBufferSource()
    source.buffer = buffer
    source.connect(this.playbackAnalyser || this.playbackContext.destination)
    this.playbackSources.add(source)
    source.onended = () => {
      this.playbackSources.delete(source)
      if (!this.playbackSources.size && this.state.phase === "speaking") this.update({ phase: "listening", visualState: "idle" })
    }
    const startAt = Math.max(this.playbackContext.currentTime + 0.02, this.playbackNextTime || 0)
    source.start(startAt)
    this.playbackNextTime = startAt + buffer.duration
  }

  private stopPlayback() {
    for (const source of this.playbackSources) {
      try { source.stop() } catch { /* already ended */ }
    }
    this.playbackSources.clear()
    this.playbackNextTime = this.playbackContext?.currentTime || 0
  }

  private async releaseMicrophone() {
    this.micProcessor?.disconnect()
    if (this.micProcessor) this.micProcessor.onaudioprocess = null
    this.micSource?.disconnect()
    if (this.micContext && this.micContext.state !== "closed") await this.micContext.close().catch(() => undefined)
    this.micStream?.getTracks().forEach((track) => track.stop())
    this.micProcessor = null
    this.micSource = null
    this.micContext = null
    this.micStream = null
  }

  async shutdownRenderer() {
    this.servicesUnsubscribe?.()
    this.servicesUnsubscribe = null
    await this.releaseMicrophone()
    this.stopPlayback()
    this.ws?.close()
    this.ws = null
  }
}

export const realtimeStore = new RealtimeStore()

export function useRealtimeStore() {
  return useSyncExternalStore(realtimeStore.subscribe, realtimeStore.getSnapshot, realtimeStore.getServerSnapshot)
}
