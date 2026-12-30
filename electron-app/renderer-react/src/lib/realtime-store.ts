import { useSyncExternalStore } from "react"
import {
  assistantRequestId,
  isBusyRealtimeError,
  normalizeRealtimeError,
  type RealtimeErrorCode,
} from "./realtime-contract.ts"

export type MessageRole = "user" | "assistant" | "system"

export type ConversationMessage = {
  id: string
  role: MessageRole
  text: string
  createdAt: number
  revisions?: {question:string;answer:string}[]
  tool?: { name: string; status: string }
  streaming?: boolean
  error?: boolean
}

export type JarvisSession = {
  sessionId: string
  sessionFile: string
  sessionName?: string
  firstMessage?: string
  messageCount?: number
}

export type BackendConfig = {
  profile?:string
  missing?:string[]
  textOnly?: boolean
  needsMobile?:boolean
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

type Center=import("@/components/companion/task-center").Center
type Flow=import("@/components/companion/shared-thread").Flow
type Turn=Flow["turns"][number]
export type PhoneState = {
  page?:Flow
  kernel?:import("@/components/companion/task-center").Center
  lan?:boolean;pcSpeech?:boolean;portable?:boolean;cloud?:boolean;desktop?:boolean;desktopVoice?:boolean;board?:boolean
  type: string; text?: string; active?:boolean; voice?:boolean; linkError?:boolean; planner:boolean
  devices: {role:string;name:string;online:boolean}[]
  environment: {soc_c?:number;free_mb?:number;shared:boolean;c3:boolean;activity:boolean}
  tasks: {name:string;state:string;witnessed:boolean;result?:unknown}[]
  notes: {id:string;text:string;revision:number;mine:boolean;source?:string}[]
  alerts: {id:string;text:string}[]
}
declare global {
  interface Window {
    device?: {action:(key:string,arg:string)=>void}
    receive?: (message:PhoneState)=>void
  }
}
export const mobile = typeof window !== "undefined" && typeof window.device?.action === "function"
export const native = (key:string,data="") => window.device?.action(key,data)
export const phoneSend = (type:string,data:object={}) => native("send",JSON.stringify({type,...data}))
export type RuntimeState = {
  routes?:Record<string,string>
  sharedDevice?:string
  center?:Center
  before?:number|null
  reconnecting?:boolean
  phone?:PhoneState
  phoneVoice?:boolean
  mobileLabel?:string
  appVersion: string
  sessionId: string
  backend: BackendConfig
  connection: "booting" | "offline" | "connecting" | "live" | "error"
  phase: "idle" | "listening" | "asr" | "thinking" | "speaking" | "sleeping" | "error"
  interrupting: boolean
  visualState: string
  sleeping: boolean
  serviceReady: boolean
  phonePreparing?: string
  micReady: boolean
  microphoneId: string
  volume: number
  messages: ConversationMessage[]
  sessions: JarvisSession[]
  sessionsLoading: boolean
  sessionError: string
  error: string
  errorCode: RealtimeErrorCode | null
  errorRecoverable: boolean
  lastUserText: string
}

type VoiceEvent = {
  type?: string
  [key: string]: unknown
}

export type MeshInfo = {
  environment?: {soc_c?: number | null; free_mb?: number | null; c3?: boolean; activity?: boolean; quiet?: boolean}
  command?: {id: string; kind: "resume" | "stop"}
  notice?: string
  offline?: boolean
  online: number
  total: number
  version: string
  verified: boolean
  roles: string[]
  goal?: string
  phase?: string
  planner: boolean
  count?: number
  checked?: number
}
export type StorageInfo = {active:string;installation:string;pending?:string;backup?:string;failed?:boolean;external:boolean;voice:boolean;memory:boolean;mobile:boolean;job?:string;stage:string;result:string}
type DesktopApp = {
  components?:(op:string)=>Promise<StorageInfo>
  textPrompt?:(event:VoiceEvent)=>void
  onTextEvent?:(listener:(event:VoiceEvent)=>void)=>()=>void
  onActivity?: (callback:(jobs:import("@/components/companion/task-center").Center["jobs"])=>void)=>()=>void
  onNotice?: (callback:(data:{body:string;id:string})=>void)=>()=>void
  followKernel?: (device:string,callback:(kernel:import("@/components/companion/task-center").Center|null)=>void)=>()=>void
  kernel?: (request:Record<string,unknown>) => Promise<import("@/components/companion/task-center").Reply|null>
  computerLoad?: () => Promise<{total:number;idle:number;memory:number;free:number;uptime:number}|null>
  meshStatus?: () => Promise<MeshInfo | null>
  phoneOpen?: () => Promise<void>
  meshOpen?: () => Promise<void>
  getInfo?: () => Promise<{ version?: string }>
  getBackendConfig?: () => Promise<Partial<BackendConfig>>
  getJarvisSessionId?: () => Promise<string | null>
  setJarvisSessionId?: (sessionId: string) => Promise<unknown>
  listJarvisSessions?: () => Promise<{ sessions?: JarvisSession[] }>
  createJarvisSession?: () => Promise<{ session?: JarvisSession }>
  renameJarvisSession?: (sessionId: string, name: string) => Promise<unknown>
  rebaseJarvisSession?: (sessionId: string) => Promise<unknown>
  startVoiceServices?: (ttsOptions?: Record<string, unknown>) => Promise<{ backend?: Partial<BackendConfig> }>
  getVoiceServicesStatus?: () => Promise<{ running?: boolean }>
  setVoiceSleeping?: (sleeping: boolean) => Promise<{ sleeping?: boolean }>
  onVoiceServicesEvent?: (callback: (event: VoiceEvent) => void) => () => void
  showModelFileDialog?: () => Promise<{ canceled: boolean; filePaths: string[] }>
  getLlmModelPath?: () => Promise<string | null>
  setLlmModelPath?: (modelPath: string | null) => Promise<boolean>
  getLlmConfig?: () => Promise<Record<string, any>>
  setLlmConfig?: (config: Record<string, any>) => Promise<boolean>
  getLlmModelInfo?: (modelPath: string) => Promise<{ exists: boolean; name?: string | null; size?: string | null }>
  scanLoraLocal?: () => Promise<{ models: Array<{ name: string; path: string; default?: boolean }> }>
  showAudioFileDialog?: () => Promise<{ canceled: boolean; filePaths: string[] }>
  getTtsConfig?: () => Promise<Record<string, any>>
  saveTtsConfig?: (config: Record<string, any>) => Promise<boolean>
  getAssetsRoot?: () => Promise<{ source: string; resolvedPath: string; exists: boolean }>
  chooseAssetsRoot?: () => Promise<{ canceled: boolean; path?: string }>
  setAssetsRoot?: (assetsRoot: string) => Promise<boolean>
  clearAssetsRoot?: () => Promise<boolean>
  getResourceStatus?: () => Promise<Record<string, any>>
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
const VOLUME_KEY = "jarvis.realtime.volume"
const MICROPHONE_KEY = "jarvis.realtime.microphone"
const initialVolume = Number(globalThis.localStorage?.getItem(VOLUME_KEY) ?? "1")
const SAMPLE_RATE = 16_000
const RESPONSE_TIMEOUT_MS = 90_000
const MAX_SETTLED_REQUEST_IDS = 64

const emptyBackend: BackendConfig = {
  httpBase: "http://127.0.0.1:8111",
  wsUrl: "ws://127.0.0.1:8111/ws/realtime",
  bridgeUrl: "",
  asrMode: "cloud",
  ttsMode: "cloud",
  llmMode: "bridge",
  llmModel: "",
  wakeWordPhrase: "小爱同学",
  assistantName: "实时语音助手",
}

const initialState: RuntimeState = {
  appVersion: "开发预览",
  sessionId: "",
  backend: emptyBackend,
  connection: "booting",
  phase: "idle",
  interrupting: false,
  visualState: "idle",
  sleeping: false,
  serviceReady: false,
  micReady: false,
  microphoneId: globalThis.localStorage?.getItem(MICROPHONE_KEY) || "",
  volume: Number.isFinite(initialVolume) ? Math.min(1, Math.max(0, initialVolume)) : 1,
  messages: [],
  sessions: [],
  sessionsLoading: false,
  sessionError: "",
  error: "",
  errorCode: null,
  errorRecoverable: false,
  lastUserText: "",
}

function makeSessionId() {
  const randomId = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)
  return `jarvis-${randomId}`
}

function makeRequestId(prefix = "react") {
  const randomId = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)
  return `${prefix}-${randomId}`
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
  private unfollow?:()=>void
  private archive:Turn[]=[]
  private get route(){
    return this.state.routes?.[this.state.sharedDevice??""]||this.state.sessionId
  }
  private syncCenter(center:Center){
    const prior=this.state.center?.flow,flow=center.flow
    if(this.archive.length&&prior&&flow)this.archive=[...new Map([...this.archive,...prior.turns].map(t=>[t.seq,t])).values()]
    if(!flow||prior?.generation!==flow.generation||!flow.turns.length)this.archive=[]
    this.update({center,reconnecting:false,before:this.archive.length?this.state.before:flow?.before})
    if(!flow){this.update({messages:[]});return}
    this.paintConversation()
  }
  private paintConversation(){
    const flow=this.state.center?.flow
    if(!flow||this.responseActive||this.currentAssistantId||["asr","thinking"].includes(this.state.phase))return
    const messages:ConversationMessage[]=[]
    const ordered=new Map([...this.archive,...flow.turns].map(t=>[t.seq,t]))
    for(const t of ordered.values()){
      const createdAt=(t.stamp??0)*1000
      const live=t.phase==="running"||t.phase==="queued"
      const status=t.phase==="queued"?"等待上一轮结束":t.phase==="running"?"正在处理…":t.phase==="interrupted"?"已停止":"本轮未完成"
      if(t.source!=="initiative")messages.push({id:"shared-"+t.id+"-q",role:"user",text:t.question,createdAt})
      messages.push({id:"shared-"+t.id+"-a",role:"assistant",text:(t.source==="initiative"?"主动跟进 · ":"")+(t.answer||status),createdAt,
        streaming:live,error:t.phase==="failed"})
    }
    this.update({messages})
  }
  private addPage(page?:Flow){
    const flow=this.state.center?.flow
    if(!page||!flow||page.generation!==flow.generation||!this.state.before||
      page.turns.some(t=>t.seq>=this.state.before!))return
    this.archive=[...new Map([...page.turns,...this.archive,...flow.turns].map(t=>[t.seq,t])).values()]
    this.update({before:page.before})
    this.paintConversation()
  }
  async chatAction(op:string,fields:Record<string,unknown>={}){
    if(mobile){phoneSend("kernel",{op,...fields});return}
    const device=this.state.sharedDevice
    if(!device)return
    const reply=await window.desktopApp?.kernel?.({op,device,...fields}).catch(()=>null)
    if(device!==this.state.sharedDevice)return
    if(reply?.page)this.addPage(reply.page)
    else if(!reply?.kernel)this.update({error:reply?.error||"请求未完成，请检查连接和授权"})
  }
  private async discover(initial=false){
    const desktop=window.desktopApp
    if(!desktop?.kernel||!desktop.followKernel)return
    const result=await desktop.kernel({op:"routes"}).catch(()=>null)
    const routes=result?.routes
    if(!routes)return
    const labels=Object.keys(routes)
    const current=this.state.sharedDevice
    if(current&&this.state.routes?.[current]!==routes[current]){
      this.unfollow?.()
      this.update({center:undefined,messages:[],before:null,reconnecting:true})
      await this.chooseDevice("",false)
    }
    this.update({routes})
    if(!current&&localStorage.getItem("qilo-private")!=="yes"){
      const saved=localStorage.getItem("qilo-main-pair")||""
      const target=labels.find(label=>routes[label]===saved)??(labels.length===1?labels[0]:"")
      if(target&&(initial||(!this.state.messages.length&&!this.state.micReady)))await this.chooseDevice(target,false)
    }
  }
  async chooseDevice(device:string,explicit=true){
    if(this.responseActive||this.state.phase==="asr"||this.state.phase==="thinking")return false
    const route=this.state.routes?.[device]
    if(device&&!route)return false
    if(explicit){
      localStorage.setItem("qilo-private",device?"no":"yes")
      if(route)localStorage.setItem("qilo-main-pair",route)
    }
    const connected=this.ws?.readyState===WebSocket.OPEN,mic=Boolean(this.micStream)
    await this.closeSocketForSession()
    this.unfollow?.()
    this.archive=[]
    this.stopPlayback()
    this.resetConversationState(this.state.sessionId)
    this.update({sharedDevice:device,center:undefined,before:null,reconnecting:!!device})
    if(device)this.unfollow=window.desktopApp?.followKernel?.(device,center=>{
      if(this.state.sharedDevice!==device)return
      if(center)this.syncCenter(center)
      else this.update({reconnecting:true})
    })
    if(connected)await this.connect(mic)
    return true
  }
  private bootstrapPromise: Promise<void> | null = null
  private ws: WebSocket | null = null
  private micStream: MediaStream | null = null
  private micContext: AudioContext | null = null
  private micSource: MediaStreamAudioSourceNode | null = null
  private micProcessor: ScriptProcessorNode | AudioWorkletNode | null = null
  private playbackEpoch = 0
  private lastTimedRequest = ""
  private speechEndAt: number | null = null
  private playbackContext: AudioContext | null = null
  private playbackAnalyser: AnalyserNode | null = null
  private playbackGain: GainNode | null = null
  private ducked = false
  private playbackNextTime = 0
  private playbackSources = new Set<AudioBufferSourceNode>()
  private playbackWatch: ReturnType<typeof setTimeout> | null = null
  private playbackGap: ReturnType<typeof setTimeout> | null = null
  private currentUserId: string | null = null
  private currentAssistantId: string | null = null
  private activeAssistantRequestId: string | null = null
  private textRequest:string|null=null
  private responseTimer: ReturnType<typeof setTimeout> | null = null
  private responseActive = false
  private interruptPending = false
  private interruptPendingRequestId: string | null = null
  private settledAssistantRequestIds = new Set<string>()
  private servicesUnsubscribe: (() => void) | null = null

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = () => this.state

  getServerSnapshot = () => initialState

  private paint=0
  private phoneSignature=""
  private linkError=""
  private update(patch: Partial<RuntimeState>) {
    const fields=Object.keys(patch) as (keyof RuntimeState)[]
    if(fields.every(key=>Object.is(this.state[key],patch[key])))return
    this.state = { ...this.state, ...patch }
    const flush=()=>{this.paint=0;for(const listener of this.listeners)listener()}
    if(typeof document!=="undefined"&&!document.hidden&&fields.every(k=>k==="messages"||k==="phone")){
      if(!this.paint)this.paint=requestAnimationFrame(flush)
    }else{
      if(this.paint)cancelAnimationFrame(this.paint)
      flush()
    }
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

  private clearResponseTimer() {
    if (!this.responseTimer) return
    clearTimeout(this.responseTimer)
    this.responseTimer = null
  }

  private startResponseTimer() {
    this.clearResponseTimer()
    this.responseActive = true
    this.responseTimer = setTimeout(() => this.handleResponseTimeout(), RESPONSE_TIMEOUT_MS)
  }

  private rememberSettledRequest(requestId: string | null) {
    if (!requestId) return
    this.settledAssistantRequestIds.add(requestId)
    if (this.settledAssistantRequestIds.size <= MAX_SETTLED_REQUEST_IDS) return
    const oldest = this.settledAssistantRequestIds.values().next().value
    if (oldest) this.settledAssistantRequestIds.delete(oldest)
  }

  private acceptsAssistantEvent(message: VoiceEvent) {
    const requestId = assistantRequestId(message)
    const type = String(message.type || "")
    if (this.interruptPending) {
      const terminalEvent = type === "assistant.completed"
        || type === "done"
        || type === "assistant.error"
        || type === "assistant.audio.error"
      if (!terminalEvent) return false
      if (requestId && this.interruptPendingRequestId && requestId !== this.interruptPendingRequestId) return false
    }
    if (requestId && this.settledAssistantRequestIds.has(requestId)) return false
    if (this.activeAssistantRequestId && requestId && requestId !== this.activeAssistantRequestId) return false
    const canStart = this.responseActive
      || Boolean(this.currentAssistantId)
      || type === "assistant.started"
      || type === "generating"
    if (!canStart) return false
    if (requestId && !this.activeAssistantRequestId) this.activeAssistantRequestId = requestId
    return true
  }

  private assistantText(id: string | null) {
    return this.state.messages.find((message) => message.id === id)?.text || ""
  }

  private settleAssistant(options: { requestId?: string | null; text?: string; error?: boolean }) {
    const requestId = options.requestId || this.activeAssistantRequestId
    const currentText = this.assistantText(this.currentAssistantId)
    const text = options.error && currentText && options.text
      ? `${currentText}\n\n${options.text}`
      : options.text || currentText

    if (this.currentAssistantId) {
      const tool = this.state.messages.find((item) => item.id === this.currentAssistantId)?.tool
      this.updateMessage(this.currentAssistantId, {
        ...(tool?.status === "调用中" ? { tool: { ...tool, status: "结果未确认" } } : {}),
        text,
        streaming: false,
        error: options.error,
      })
    } else if (text) {
      this.appendMessage("assistant", text, { streaming: false, error: options.error })
    }

    this.rememberSettledRequest(requestId || null)
    this.clearResponseTimer()
    this.responseActive = false
    this.currentAssistantId = null
    this.activeAssistantRequestId = null
    queueMicrotask(()=>this.paintConversation())
  }

  private settleUserError(message: string) {
    if (this.currentUserId) {
      this.updateMessage(this.currentUserId, { text: message, streaming: false, error: true })
    } else {
      this.appendMessage("user", message, { streaming: false, error: true })
    }
    this.currentUserId = null
  }

  private sendInterruptSignal(requestId: string | null = null) {
    if(this.state.backend.textOnly||this.textRequest&&this.textRequest===requestId){
      window.desktopApp?.textPrompt?.({type:"interrupt",request_id:requestId})
      return true
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    this.ws.send(JSON.stringify({ type: "interrupt", request_id: requestId || makeRequestId("interrupt") }))
    return true
  }

  private finishInterrupt(){
    if(!this.interruptPending)return
    this.settleAssistant({text:this.assistantText(this.currentAssistantId)||"本轮已中断。",error:false})
    this.interruptPending=false
    this.interruptPendingRequestId=null
    this.update({interrupting:false,phase:this.state.sleeping?"sleeping":"listening",visualState:"idle"})
  }

  private handleResponseTimeout() {
    this.responseTimer = null
    if (!this.responseActive) return
    const requestId = this.activeAssistantRequestId
    if (this.interruptPending) {
      this.settleAssistant({ requestId, text: "本轮已中断。", error: false })
      this.interruptPending = false
      this.interruptPendingRequestId = null
      this.update({
        interrupting: false,
        phase: this.ws?.readyState === WebSocket.OPEN ? "listening" : "error",
        visualState: "idle",
        error: "",
        errorCode: null,
        errorRecoverable: false,
      })
      return
    }
    this.stopPlayback()
    if(this.textRequest===requestId&&requestId)this.sendInterruptSignal(requestId)
    const error = normalizeRealtimeError({ type: "assistant.error", code: "timeout" })
    this.settleAssistant({ requestId, text: error.message, error: true })
    this.update({
      connection: this.ws?.readyState === WebSocket.OPEN ? "live" : "error",
      phase: this.ws?.readyState === WebSocket.OPEN ? "listening" : "error",
      visualState: "error",
      error: error.message,
      errorCode: error.code,
      errorRecoverable: error.retryable,
    })
    this.sendInterruptSignal(requestId)
  }

  private ensureSessionId() {
    const sessionId = sessionIdFromStorage()
    globalThis.localStorage?.setItem(SESSION_KEY, sessionId)
    void window.desktopApp?.setJarvisSessionId?.(sessionId)
    if (this.state.sessionId !== sessionId) this.update({ sessionId })
    return sessionId
  }

  private normalizeSessions(value: unknown): JarvisSession[] {
    if (!Array.isArray(value)) return []
    return value.filter((session): session is JarvisSession => (
      Boolean(session)
      && typeof session === "object"
      && typeof (session as JarvisSession).sessionId === "string"
      && /^jarvis-[A-Za-z0-9._-]+$/.test((session as JarvisSession).sessionId)
    ))
  }

  async loadSessions() {
    const listSessions = window.desktopApp?.listJarvisSessions
    if (!listSessions) return []
    this.update({ sessionsLoading: true, sessionError: "" })
    try {
      const payload = await listSessions()
      const sessions = this.normalizeSessions(payload?.sessions)
      this.update({ sessions })
      return sessions
    } catch (error) {
      const message = String(error instanceof Error ? error.message : error)
      this.update({ sessionError: message || "会话列表暂不可用" })
      return []
    } finally {
      this.update({ sessionsLoading: false })
    }
  }

  private resetConversationState(sessionId: string) {
    this.clearResponseTimer()
    this.responseActive = false
    this.currentUserId = null
    this.currentAssistantId = null
    this.activeAssistantRequestId = null
    this.interruptPending = false
    this.interruptPendingRequestId = null
    this.settledAssistantRequestIds.clear()
    globalThis.localStorage?.setItem(SESSION_KEY, sessionId)
    this.update({
      sessionId,
      messages: [],
      lastUserText: "",
      error: "",
      errorCode: null,
      errorRecoverable: false,
      phase: "idle",
      interrupting: false,
      visualState: "idle",
    })
  }

  async voiceProfile(op:string){
    const desktop=window.desktopApp
    if(!desktop?.components)return
    if(op.startsWith("mode:")){
      if(this.state.connection==="connecting"||this.state.micReady||this.responseActive||this.heldAudio||
         this.playbackSources.size||this.state.phase==="asr")throw Error("请先关麦并等当前回复结束")
      if(this.ws){
        await this.closeSocketForSession()
        this.update({connection:"offline",phase:"idle",serviceReady:false,micReady:false})
      }
    }
    const info=await desktop.components(op)
    if(info&&!info.job){
      const backend=await desktop.getBackendConfig?.()
      if(backend)this.update({backend:mergeBackend(backend)})
    }
    return info
  }

  private async closeSocketForSession() {
    const socket = this.ws
    if (!socket) return
    this.clearResponseTimer()
    this.responseActive = false
    this.ws = null
    if (socket.readyState === WebSocket.OPEN) {
      try { socket.send(JSON.stringify({ type: "session.stop" })) } catch { /* socket is closing */ }
    }
    try { socket.close() } catch { /* socket is already closed */ }
    this.stopPlayback()
    await this.releaseMicrophone()
  }

  async selectSession(sessionId: string) {
    const normalized = String(sessionId || "").trim()
    if (!/^jarvis-[A-Za-z0-9._-]+$/.test(normalized)) return false
    if(this.state.sharedDevice&&!await this.chooseDevice(""))return false
    if (normalized === this.state.sessionId) return true
    const wasConnected = this.ws?.readyState === WebSocket.OPEN
    const withMicrophone = Boolean(this.micStream)
    await this.closeSocketForSession()
    const saved = await window.desktopApp?.setJarvisSessionId?.(normalized)
    if (saved === false) throw new Error("会话 ID 保存失败")
    this.resetConversationState(normalized)
    await this.loadSessions()
    if (wasConnected) await this.connect(withMicrophone)
    return true
  }

  async createSession() {
    const created = await window.desktopApp?.createJarvisSession?.()
    const sessionId = created?.session?.sessionId
    if (!sessionId) throw new Error("新会话创建失败")
    await this.selectSession(sessionId)
    return created.session
  }

  async renameSession(sessionId: string, name: string) {
    await window.desktopApp?.renameJarvisSession?.(sessionId, name)
    await this.loadSessions()
  }

  async rebaseSession() {
    const sessionId = this.state.sessionId
    if (!sessionId || this.responseActive) return false
    const wasConnected = this.ws?.readyState === WebSocket.OPEN
    const withMicrophone = Boolean(this.micStream)
    await this.closeSocketForSession()
    await window.desktopApp?.rebaseJarvisSession?.(sessionId)
    this.resetConversationState(sessionId)
    await this.loadSessions()
    if (wasConnected) await this.connect(withMicrophone)
    return true
  }

  private phoneEvent = (event: PhoneState) => {
    const text=event.text ?? ""
    const idle=this.state.micReady?"listening":"idle"
    if(event.type==="error")this.linkError=event.linkError?text:""
    if(event.type==="state"&&event.cloud&&this.linkError){
      if(this.state.error===this.linkError)this.update({error:""})
      this.linkError=""
    }
    switch(event.type){
      case "connecting": this.update({mobileLabel:"正在连接",phoneVoice:event.voice,connection:"connecting"});break
      case "pair.retry": this.update({mobileLabel:"配对未完成",connection:"offline",serviceReady:false});break
      case "speech.result": window.dispatchEvent(new CustomEvent("speech.result",{detail:event}));break;
      case "model.result": window.dispatchEvent(new CustomEvent("model.result",{detail:event}));break
      case "drive.reply":window.dispatchEvent(new CustomEvent("drive.reply",{detail:event}));break
      case "history":this.addPage(event.page);break
      case "state":{
        const signature=JSON.stringify(event)
        if(signature!==this.phoneSignature){
          this.phoneSignature=signature
          this.update({phone:event})
          if(event.kernel?.flow)this.syncCenter(event.kernel)
          else if(this.state.center)this.update({center:undefined,messages:[],before:null})
        }
        break
      }
      case "paired": this.update({connection:"live",mobileLabel:event.portable&&!event.desktop?"随身在线":"已连接",phoneVoice:event.voice,serviceReady:true,...(!this.state.serviceReady?{error:""}:{})}); native("volume",String(this.state.volume));break
      case "offline": case "revoked": case "paused":
        this.currentAssistantId=null
        this.phoneSignature=""
        this.update({mobileLabel:event.type==="revoked"?"连接手机":event.type==="offline"?"正在重连":"已暂停",phase:"idle",phonePreparing:"",micReady:false,serviceReady:false,connection:"offline",
          ...(event.type==="revoked"?{messages:[],phone:undefined,phoneVoice:false,center:undefined,before:null}:{})});break
      case "asr.discard":
        this.update({messages:this.state.messages.filter(m=>m.id!==this.currentUserId),phase:idle})
        this.currentUserId=null
        break
      case "asr.partial":
        if(this.currentUserId)this.updateMessage(this.currentUserId,{text})
        else this.currentUserId=this.appendMessage("user",text,{streaming:true})
        this.update({phase:"asr"})
        break
      case "voice.preparing":this.update({phonePreparing:text,error:"",micReady:false});break
      case "mic":
        this.update({phonePreparing:""})
        if(!event.active&&this.currentUserId){
          this.update({messages:this.state.messages.filter(m=>m.id!==this.currentUserId)})
          this.currentUserId=null
        }
        this.update({micReady:event.active,phase:event.active?"listening":"idle",error:""});break
      case "asr.completed": if(text){
        if(this.currentUserId)this.updateMessage(this.currentUserId,{text,streaming:false})
        else this.appendMessage("user",text)
        this.currentUserId=null
        this.update({phase:"thinking"})
      }break
      case "assistant.started":this.currentAssistantId=null;this.update({phase:"thinking"});break
      case "assistant.delta":{
        if(!this.currentAssistantId)this.currentAssistantId=this.appendMessage("assistant","",{streaming:true})
        const prior=this.state.messages.find(x=>x.id===this.currentAssistantId)?.text??""
        this.updateMessage(this.currentAssistantId,{text:prior+text})
        break
      }
      case "audio":this.update({phase:"speaking"});break
      case "audio.done":case "assistant.interrupted":case "assistant.completed":case "error":
        this.updateMessage(this.currentAssistantId,{streaming:false})
        this.currentAssistantId=null
        this.update({phase:event.type==="assistant.completed"&&this.state.phase==="speaking"&&this.state.micReady&&this.state.phone?.portable&&!this.state.phone.pcSpeech?"speaking":idle,error:event.type==="error"?(text||"请检查电脑上的语音服务"):""});this.paintConversation();break
    }
  }
  async bootstrap() {
    if (mobile) {
      if(window.receive!==this.phoneEvent){window.receive=this.phoneEvent;native("ready")}
      return
    }
    if (this.bootstrapPromise) return this.bootstrapPromise
    this.bootstrapPromise = (async () => {
      const desktop = window.desktopApp
      desktop?.onTextEvent?.(event=>this.handleMessage(event))
      const [infoResult, config, storedSession, sessionsResult] = await Promise.all([
        desktop?.getInfo?.().catch(() => ({})) ?? Promise.resolve({}),
        desktop?.getBackendConfig?.().catch(() => ({})) ?? Promise.resolve({}),
        desktop?.getJarvisSessionId?.().catch(() => null) ?? Promise.resolve(null),
        desktop?.listJarvisSessions?.().catch(() => null) ?? Promise.resolve(null),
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
        sessions: this.normalizeSessions(sessionsResult?.sessions),
        connection: "offline",
        error: "",
        errorCode: null,
        errorRecoverable: false,
      })
      await this.discover(true)
      if(desktop?.followKernel)window.setInterval(()=>{if(!document.hidden)void this.discover()},30000)
      // The desktop bridge can start after the first history request.
      let retryHistory = !sessionsResult
      this.servicesUnsubscribe = desktop?.onVoiceServicesEvent?.((event) => {
        if (event.type === "process.output" || event.type === "warmup.begin") {
          this.update({ serviceReady: false })
        }
        if (event.type === "warmup.completed") {
          this.update({ serviceReady: true })
          if (retryHistory && !this.state.sessionsLoading) {
            retryHistory = false
            if (!this.state.sessions.length) void this.loadSessions()
          }
        }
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
      this.playbackGain = this.playbackContext.createGain()
      this.playbackGain.gain.value = this.state.volume
      this.playbackAnalyser.connect(this.playbackGain)
      this.playbackGain.connect(this.playbackContext.destination)
      window.__ttsAudioAnalyser = this.playbackAnalyser
      this.playbackNextTime = 0
    }
    if (this.playbackContext.state === "suspended") await this.playbackContext.resume()
  }

  private openInput(id: string) {
    return navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
        ...(id ? { deviceId: { exact: id } } : {}) },
    })
  }

  async selectMicrophone(id: string) {
    if (this.state.microphoneId === id) return
    const context = this.micContext
    const processor = this.micProcessor
    if (this.micStream && context && processor) {
      // Keep the active track alive until the replacement is connected.
      const stream = await this.openInput(id)
      try {
        if (context !== this.micContext || processor !== this.micProcessor) throw new Error("录音已关闭")
        const source = context.createMediaStreamSource(stream)
        source.connect(processor)
        this.micSource?.disconnect()
        this.micStream.getTracks().forEach(track => track.stop())
        this.micSource = source
        this.micStream = stream
      } catch (error) {
        stream.getTracks().forEach(track => track.stop())
        throw error
      }
    }
    globalThis.localStorage?.setItem(MICROPHONE_KEY, id)
    this.update({ microphoneId: id })
  }

  async muteMicrophone() {
    if(mobile){if(this.state.micReady)native("mic");return}
    if(this.ws?.readyState===WebSocket.OPEN && !this.heldAudio)
      this.ws.send(JSON.stringify({type:"capture.mode",mode:"hold"}))
    await this.releaseMicrophone()
    this.update({ micReady: false })
  }

  setVolume(value: number) {
    if (!Number.isFinite(value)) return
    const volume = Math.min(1, Math.max(0, value))
    globalThis.localStorage?.setItem(VOLUME_KEY, String(volume))
    this.update({ volume })
    if(mobile)native("volume",String(volume))
    this.duckPlayback(this.ducked)
  }

  // A small history for the island meter. Never keep PCM after release.
  readonly inputLevels = new Float32Array(7)
  private heldAudio: {frames:ArrayBuffer[];size:number;released:boolean;cancelled:boolean}|null=null
  private holdStarting=false
  async beginHold(){
    if(mobile){native("ptt","start");return}
    if(this.holdStarting||this.heldAudio)return
    const hold={frames:[] as ArrayBuffer[],size:0,released:false,cancelled:false}
    this.inputLevels.fill(0)
    this.heldAudio=hold
    this.holdStarting=true
    try{
      this.prepareHold()
      const mic=this.ensureMicrophone().then(async()=>{
        if(hold.released)await this.muteMicrophone()
      })
      const setup=await Promise.allSettled([this.connect(false),mic])
      if(setup.some(item=>item.status==='rejected'))throw new Error('voice setup')
      if(this.state.sleeping)await this.setSleeping(false)
      if(hold.released)await this.flushHold(hold)
    }catch{
      this.heldAudio=null
      await this.muteMicrophone()
      this.update({error:"请检查麦克风权限和语音服务"})
    }finally{this.holdStarting=false}
  }
  async endHold(cancel=false){
    if(mobile){native("ptt",cancel?"cancel":"release");return}
    const hold=this.heldAudio
    if(!hold)return
    hold.released=true;hold.cancelled=cancel
    if(!this.holdStarting)await this.flushHold(hold)
    else if(this.micProcessor)await this.muteMicrophone()
  }
  private async flushHold(hold:{frames:ArrayBuffer[];size:number;released:boolean;cancelled:boolean}){
    if(this.heldAudio!==hold)return
    await this.muteMicrophone()
    this.heldAudio=null
    if(hold.cancelled)return
    if(hold.size<6400||hold.size>640000){this.update({error:"请按住 0.2 至 20 秒后松开"});return}
    if(this.ws?.readyState!==WebSocket.OPEN){this.update({error:"语音服务已断开"});return}
    const pcm=hold.frames.map(f=>{
      const bytes=new Uint8Array(f)
      let s=""
      for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192))
      return s
    }).join("")
    this.ws.send(JSON.stringify({type:"audio.hold",pcm:btoa(pcm)}))
    this.update({phase:"asr"})
  }

  private async ensureMicrophone() {
    if (this.micStream && this.micContext && this.micProcessor && this.micSource) return
    const stream = await this.openInput(this.state.microphoneId).catch(async error => {
      if (!this.state.microphoneId || !["OverconstrainedError", "NotFoundError"].includes(error.name)) throw error
      await this.selectMicrophone("")
      return this.openInput("")
    })
    this.micStream = stream
    const context = new AudioContext({ sampleRate: SAMPLE_RATE })
    this.micContext = context
    await context.resume()
    const source = context.createMediaStreamSource(stream)
    let processor: AudioWorkletNode | ScriptProcessorNode
    const send = (buffer: ArrayBuffer) => {
      if(this.micContext!==context)return
      if(this.heldAudio){
        const hold=this.heldAudio
        if(!hold.released&&hold.size<=640000){
          hold.frames.push(buffer.slice(0))
          if(hold.size<256000&&hold.size+buffer.byteLength>=256000&&this.ws?.readyState===WebSocket.OPEN)
            this.ws.send(JSON.stringify({type:"capture.prepare",long:true}))
          hold.size+=buffer.byteLength
          const pcm=new Int16Array(buffer)
          let energy=0
          for(let i=0;i<pcm.length;i++)energy+=pcm[i]*pcm[i]
          const rms=Math.sqrt(energy/Math.max(1,pcm.length))/32768
          this.inputLevels.copyWithin(0,1)
          this.inputLevels[6]=Math.min(1,Math.log1p(rms*90)/3)
        }
        return
      }
      if(this.ws?.readyState===WebSocket.OPEN)this.ws.send(buffer)
    }
    try {
      if (context.sampleRate !== SAMPLE_RATE) throw new Error("resampling required")
      await context.audioWorklet.addModule(new URL("./pcm-capture.js", document.baseURI).href)
      const worklet = new AudioWorkletNode(context, "pcm-capture")
      worklet.port.onmessage = (event) => send(event.data)
      processor = worklet
    } catch (error) {
      console.warn("Using legacy microphone capture", error)
      const fallback = context.createScriptProcessor(512, 1, 1)
      fallback.onaudioprocess = (event) => {
        const samples = resamplePcm(event.inputBuffer.getChannelData(0), context.sampleRate, SAMPLE_RATE)
        const pcm = new Int16Array(samples.length)
        for (let i = 0; i < samples.length; i++) {
          const sample = Math.max(-1, Math.min(1, samples[i]))
          pcm[i] = sample * (sample < 0 ? 32768 : 32767)
        }
        send(pcm.buffer)
      }
      processor = fallback
    }
    source.connect(processor)
    processor.connect(context.destination)
    this.micSource = source
    this.micProcessor = processor
    this.update({ micReady: true })
  }

  prepareHold(){
    if(!mobile && this.ws?.readyState===WebSocket.OPEN && !this.state.micReady)
      this.ws.send(JSON.stringify({type:"capture.prepare"}))
  }

  async connect(withMicrophone = true) {
    if(mobile){
      if(!this.state.phoneVoice||!this.state.serviceReady)throw Error("pair")
      if(withMicrophone&&!this.state.micReady)native("mic")
      return
    }
    await this.bootstrap()
    if(this.state.backend.textOnly){
      if(withMicrophone)throw Error("请在设置的「模型与语音」中完成语音配置")
      this.update({connection:"live",serviceReady:true,phase:"idle"})
      return
    }
    if (this.ws?.readyState === WebSocket.OPEN) {
      if (withMicrophone) {
        await this.ensureMicrophone()
        this.ws.send(JSON.stringify({type:"capture.mode",mode:"continuous"}))
      }
      if (!this.responseActive) {
        this.update({
          connection: "live",
          phase: this.state.sleeping ? "sleeping" : "listening",
          error: "",
          errorCode: null,
          errorRecoverable: false,
          interrupting: false,
        })
      }
      return
    }
    this.update({ connection: "connecting", error: "", phase: "idle" })
    let socket: WebSocket | null = null
    try {
      await this.ensurePlayback()
      const started = await window.desktopApp?.startVoiceServices?.({})
      if (started?.backend) this.update({ backend: mergeBackend({ ...this.state.backend, ...started.backend }) })
      if (withMicrophone) await this.ensureMicrophone()
      let resolveOpen: (() => void) | null = null
      let rejectOpen: ((error: Error) => void) | null = null
      let openSettled = false
      const socketOpened = new Promise<void>((resolve, reject) => {
        resolveOpen = () => {
          if (openSettled) return
          openSettled = true
          resolve()
        }
        rejectOpen = (error) => {
          if (openSettled) return
          openSettled = true
          reject(error)
        }
      })
      const url = new URL(this.state.backend.wsUrl)
      if(!withMicrophone)url.searchParams.set("capture","hold")
      const openedSocket = new WebSocket(url.href)
      socket = openedSocket
      this.ws = openedSocket
      openedSocket.binaryType = "arraybuffer"
      openedSocket.onopen = () => {
        this.update({ connection: "live", serviceReady: true, phase: "listening" })
        openedSocket.send(JSON.stringify({
          type: "session.start",
          client: "electron-react-shell",
          playback_feedback: withMicrophone,
          session_id: this.route || this.ensureSessionId(),
          tts_options: {},
          logging_enabled: false,
        }))
        resolveOpen?.()
      }
      openedSocket.onmessage = (event) => {
        if (typeof event.data !== "string") return
        try {
          this.handleMessage(JSON.parse(event.data) as VoiceEvent)
        } catch (error) {
          const normalized = normalizeRealtimeError({ type: "error", message: String(error instanceof Error ? error.message : error) })
          this.settleAssistant({ text: normalized.message, error: true })
          this.interruptPending = false
          this.interruptPendingRequestId = null
          this.update({ connection: "error", phase: "error", visualState: "error", error: normalized.message, errorCode: normalized.code, errorRecoverable: normalized.retryable, interrupting: false })
        }
      }
      openedSocket.onerror = () => {
        const error = normalizeRealtimeError({ type: "error", code: "transport" })
        this.settleAssistant({ text: error.message, error: true })
        this.interruptPending = false
        this.interruptPendingRequestId = null
        this.update({
          connection: "error",
          phase: "error",
          visualState: "error",
          error: error.message,
          errorCode: error.code,
          errorRecoverable: error.retryable,
          interrupting: false,
        })
        rejectOpen?.(new Error(error.message))
      }
      openedSocket.onclose = () => {
        rejectOpen?.(new Error("实时通道连接失败"))
        if (this.ws !== openedSocket) return
        this.ws = null
        if (this.responseActive) {
          const error = normalizeRealtimeError({ type: "error", code: "transport" })
          this.settleAssistant({ text: error.message, error: true })
          this.update({ error: error.message, errorCode: error.code, errorRecoverable: error.retryable })
        }
        this.stopPlayback()
        this.interruptPending = false
        this.interruptPendingRequestId = null
        void this.releaseMicrophone()
        this.update({
          connection: "offline",
          phase: this.state.error ? "error" : "idle",
          visualState: this.state.error ? "error" : "idle",
          micReady: false,
        })
      }
      await socketOpened
    } catch (error) {
      if (socket && this.ws === socket) {
        this.ws = null
        try { socket.close() } catch { /* socket is already closed */ }
      }
      const normalized = normalizeRealtimeError({ type: "error", message: String(error instanceof Error ? error.message : error) })
      this.settleAssistant({ text: normalized.message, error: true })
      this.interruptPending = false
      this.interruptPendingRequestId = null
      this.update({
        connection: "error",
        error: normalized.message,
        errorCode: normalized.code,
        errorRecoverable: normalized.retryable,
        interrupting: false,
        phase: "error",
        visualState: "error",
      })
      await this.releaseMicrophone()
    }
  }

  private handleMessage(message: VoiceEvent) {
    const type = String(message.type || "")
    switch (type) {
      case "session.ready":
      case "server.ready":
        this.update({
          ...(message.llm_model ? { backend: { ...this.state.backend, llmModel: String(message.llm_model) } } : {}),
          connection: "live",
          serviceReady: true,
          phase: this.state.sleeping ? "sleeping" : "listening",
          error: "",
          errorCode: null,
          errorRecoverable: false,
        })
        break
      case "speech.fallback":
        this.update({ error: "当前合成服务暂不可用，本轮已切回本地 MeloTTS。" })
        break
      case "playback.duck":
        this.duckPlayback(Boolean(message.active))
        break
      case "vad":
        if (message.speaking) {
          if (this.playbackSources.size || this.state.phase === "speaking" || this.state.phase === "thinking") {
            this.interrupt(!message.auto_interrupt)
          }
          this.update({ phase: "listening", visualState: "listening" })
        }
        break
      case "asr.partial": {
        const text = String(message.text || "").trim()
        if (!text) break
        if (this.state.messages.some((item) => item.id === this.currentUserId && item.streaming)) {
          this.updateMessage(this.currentUserId, { text })
        } else {
          this.currentUserId = this.appendMessage("user", text, { streaming: true })
        }
        break
      }
      case "asr.started":
        this.speechEndAt = performance.now() - Number(message.since_user_done_ms || 0)
        if (!this.state.messages.some((item) => item.id === this.currentUserId && item.streaming)) {
          this.currentUserId = this.appendMessage("user", "正在识别…", { streaming: true })
        }
        this.update({ phase: "asr", visualState: "dictating" })
        break
      case "asr.ignored":
      case "asr.completed":
      case "user_text":
        {
          const text = String(message.text || "")
          if (!text.trim()) {
            if (this.state.phase === "asr") {
              const messages = this.state.messages.filter((item) => item.id !== this.currentUserId)
              this.currentUserId = null
              this.speechEndAt = null
              this.update({ messages, phase: "listening", visualState: "idle" })
            }
            break
          }
          this.updateMessage(this.currentUserId, { text, streaming: false })
          this.update({ lastUserText: text })
        }
        this.update({ phase: "thinking", visualState: "thinking" })
        break
      case "assistant.started":
      case "generating":
        if (!this.acceptsAssistantEvent(message)) break
        this.activeAssistantRequestId = assistantRequestId(message) || this.activeAssistantRequestId
        this.currentAssistantId = this.appendMessage("assistant", "", { streaming: true })
        this.startResponseTimer()
        this.update({ phase: "thinking", visualState: "thinking" })
        break
      case "assistant.delta":
        if (!this.acceptsAssistantEvent(message)) break
        this.startResponseTimer()
        if (!this.currentAssistantId) this.currentAssistantId = this.appendMessage("assistant", "", { streaming: true })
        this.updateMessage(this.currentAssistantId, { text: `${this.state.messages.find((item) => item.id === this.currentAssistantId)?.text || ""}${String(message.text || "")}` })
        break
      case "text":
        if (!this.acceptsAssistantEvent(message)) break
        this.startResponseTimer()
        if (!this.currentAssistantId) this.currentAssistantId = this.appendMessage("assistant", "", { streaming: true })
        this.updateMessage(this.currentAssistantId, { text: `${this.state.messages.find((item) => item.id === this.currentAssistantId)?.text || ""}${String(message.content || "")}` })
        break
      case "interrupt.ack":
        if (this.interruptPending && (!this.interruptPendingRequestId ||
            message.request_id === this.interruptPendingRequestId ||
            message.interrupted_request_id === this.interruptPendingRequestId)) this.finishInterrupt()
        break
      case "assistant.text.completed":
        if (this.acceptsAssistantEvent(message) && this.currentAssistantId) {
          this.updateMessage(this.currentAssistantId,{streaming:false})
        }
        break
      case "assistant.audio.start":
        // The engine can still be loading. Signal playback at the first PCM.
        break
      case "assistant.audio.chunk":
        if (!this.acceptsAssistantEvent(message)) break
        if(this.responseActive)this.startResponseTimer()
        void this.playChunk(String(message.data || ""), Number(message.sample_rate || 44_100), assistantRequestId(message) || "")
        break
      case "assistant.audio.completed":
        if (!this.acceptsAssistantEvent(message)) break
        if (message.interrupted) this.stopPlayback()
        break
      case "assistant.completed":
      case "done":
        if (!this.acceptsAssistantEvent(message)) break
        if (message.interrupted) {
          this.stopPlayback()
          this.settleAssistant({ requestId: assistantRequestId(message), text: this.assistantText(this.currentAssistantId)||"本轮已中断。", error: false })
          this.interruptPending = false
          this.interruptPendingRequestId = null
          this.update({ phase: "listening", visualState: "idle", interrupting: false, error: "", errorCode: null, errorRecoverable: false })
          break
        }
        this.settleAssistant({
          requestId: assistantRequestId(message),
          text: String(message.text || this.assistantText(this.currentAssistantId)),
          error: false,
        })
        this.update({
          phase: this.playbackSources.size ? "speaking" : "listening",
          visualState: this.playbackSources.size ? "speaking" : "idle",
          interrupting: false,
        })
        this.interruptPending = false
        this.interruptPendingRequestId = null
        break
      case "assistant.sleep_state":
        this.update({ sleeping: Boolean(message.sleeping), phase: message.sleeping ? "sleeping" : "listening", visualState: message.sleeping ? "sleeping" : "waking" })
        break
      case "assistant.awake":
        this.update({ sleeping: false, phase: "listening", visualState: "waking" })
        break
      case "visual.state":
        {
          if (message.assistant_request_id && !this.acceptsAssistantEvent(message)) break
          const tool = String(message.source || "")
          const name = new Map([
            ["netease_music", "网易云音乐"], ["screen_snapshot", "屏幕截图"],
            ["screen_state", "屏幕状态"], ["screen_action", "桌面操作"], ["delegate_task", "任务委派"],
          ]).get(tool)
          if (name && this.currentAssistantId && message.assistant_request_id) {
            const status = message.phase === "error" ? "调用失败" : message.phase === "completed" ? "调用结束" : "调用中"
            this.updateMessage(this.currentAssistantId, { tool: { name, status } })
          }
          const mode = String(message.mode || message.state || "idle")
          this.update({ visualState: mode })
          window.dispatchEvent(new CustomEvent("whispera:orb-state", { detail: { ...message, mode } }))
        }
        break
      case "assistant.audio.error":
        {
          if (!this.acceptsAssistantEvent(message)) break
          if (this.interruptPending) {
            this.stopPlayback()
            this.settleAssistant({ requestId: assistantRequestId(message), text: this.assistantText(this.currentAssistantId)||"本轮已中断。", error: false })
            this.interruptPending = false
            this.interruptPendingRequestId = null
            this.update({ phase: "listening", visualState: "idle", interrupting: false, error: "", errorCode: null, errorRecoverable: false })
            break
          }
          const error = normalizeRealtimeError(message)
          this.settleAssistant({ requestId: assistantRequestId(message), text: error.message, error: true })
          this.stopPlayback()
          this.update({
            connection: this.ws?.readyState === WebSocket.OPEN ? "live" : "error",
            phase: this.ws?.readyState === WebSocket.OPEN ? "listening" : "error",
            visualState: "error",
            error: error.message,
            errorCode: error.code,
            errorRecoverable: error.retryable,
          })
          this.interruptPending = false
          this.interruptPendingRequestId = null
        }
        break
      case "assistant.error":
        {
          if (!this.acceptsAssistantEvent(message)) break
          if (this.interruptPending) {
            this.stopPlayback()
            this.settleAssistant({ requestId: assistantRequestId(message), text: this.assistantText(this.currentAssistantId)||"本轮已中断。", error: false })
            this.interruptPending = false
            this.interruptPendingRequestId = null
            this.update({ phase: "listening", visualState: "idle", interrupting: false, error: "", errorCode: null, errorRecoverable: false })
            break
          }
          const error = normalizeRealtimeError(message)
          this.settleAssistant({ requestId: assistantRequestId(message), text: error.message, error: true })
          this.stopPlayback()
          this.update({
            connection: this.ws?.readyState === WebSocket.OPEN ? "live" : "error",
            phase: this.ws?.readyState === WebSocket.OPEN ? "listening" : "error",
            visualState: "error",
            error: error.message,
            errorCode: error.code,
            errorRecoverable: error.retryable,
          })
          this.interruptPending = false
          this.interruptPendingRequestId = null
        }
        break
      case "asr.error":
        {
          const error = normalizeRealtimeError(message)
          this.clearResponseTimer()
          this.responseActive = false
          this.settleUserError(error.message)
          this.update({
            connection: this.ws?.readyState === WebSocket.OPEN ? "live" : "error",
            phase: this.ws?.readyState === WebSocket.OPEN ? "listening" : "error",
            visualState: "error",
            error: error.message,
            errorCode: error.code,
            errorRecoverable: error.retryable,
          })
          this.interruptPending = false
          this.interruptPendingRequestId = null
        }
        break
      case "error":
        {
          if (isBusyRealtimeError(message)) {
            if(message.request_id && message.request_id===this.activeAssistantRequestId && !this.currentAssistantId){
              const text="上一轮仍在结束，请稍后重试。"
              this.settleAssistant({text,error:true})
              this.update({phase:"listening",visualState:"idle",error:text})
              break
            }
            this.update({ error: "", errorCode: null, errorRecoverable: false })
            break
          }
          const error = normalizeRealtimeError(message)
          this.settleAssistant({ text: error.message, error: true })
          this.stopPlayback()
          this.update({
            connection: this.ws?.readyState === WebSocket.OPEN ? "live" : "error",
            phase: this.ws?.readyState === WebSocket.OPEN ? "listening" : "error",
            visualState: "error",
            error: error.message,
            errorCode: error.code,
            errorRecoverable: error.retryable,
          })
        }
        break
      default:
        break
    }
  }

  // Keep the earlier answer accessible. Resending cannot undo a completed tool call.
  private addQuestion(text:string,editId?:string){
    const list=this.state.messages
    const index=editId?list.findIndex(m=>m.id===editId&&m.role==="user"):-1
    const prior=list[index],reply=list[index+1]
    if(prior&&!prior.streaming&&index===list.length-2&&reply.role==="assistant"&&!reply.streaming&&!reply.tool){
      const revisions=[...(prior.revisions||[]),{question:prior.text,answer:reply.text}]
      this.update({messages:[...list.slice(0,index),{...prior,text,createdAt:Date.now(),revisions}]})
      return prior.id
    }
    return this.appendMessage("user",text)
  }

  sendText(text: string,editId?:string) {
    if(this.state.sharedDevice&&(!this.state.center?.flow||this.state.reconnecting))return false
    // Reserve room for metadata in the gateway's 64 KiB JSON line.
    if(this.state.center?.flow&&new TextEncoder().encode(JSON.stringify(text)).length>60*1024){
      this.update({error:"这条消息超过传输帧容量，请拆分或作为文件发送"})
      return false
    }
    if(mobile){
      if(!this.state.phoneVoice||!this.state.serviceReady||!text.trim()||(!this.state.center?.flow&&text.length>1200))return false
      this.addQuestion(text,editId)
      this.update({phase:"thinking",error:""})
      phoneSend("text",{text})
      return true
    }
    const normalized = text.trim()
    const responseBusy = this.responseActive
      || this.playbackSources.size > 0
      || this.state.phase === "asr"
      || this.state.phase === "thinking"
      || this.state.phase === "speaking"
      || this.interruptPending
    const direct=!!globalThis.window?.desktopApp?.textPrompt&&
      (this.state.backend.textOnly||this.ws?.readyState!==WebSocket.OPEN)
    if(!normalized||responseBusy||(!direct&&this.ws?.readyState!==WebSocket.OPEN))return false
    if(direct&&!this.route)return false
    this.speechEndAt = null
    const requestId = makeRequestId()
    this.currentUserId = this.addQuestion(normalized,editId)
    this.currentAssistantId = null
    this.activeAssistantRequestId = requestId
    this.update({ phase: "thinking", visualState: "sending", error: "", errorCode: null, errorRecoverable: false, lastUserText: normalized })
    this.startResponseTimer()
    try {
      const request={type:"text.input",request_id:requestId,text:normalized,tts_options:{}}
      this.textRequest=direct?requestId:null
      if(direct)window.desktopApp!.textPrompt!({...request,session_id:this.route})
      else this.ws!.send(JSON.stringify(request))
    } catch (error) {
      const normalizedError = normalizeRealtimeError({ type: "error", message: String(error instanceof Error ? error.message : error) })
      this.settleAssistant({ text: normalizedError.message, error: true })
      this.update({ connection: "error", phase: "error", visualState: "error", error: normalizedError.message, errorCode: normalizedError.code, errorRecoverable: normalizedError.retryable })
      return false
    }
    return true
  }

  interrupt(notifyServer = true) {
    if(mobile){
      phoneSend("interrupt")
      this.updateMessage(this.currentAssistantId,{streaming:false})
      this.currentAssistantId=null
      this.update({phase:this.state.micReady?"listening":"idle"})
      return
    }
    this.stopPlayback()
    const requestId = this.activeAssistantRequestId
    if (requestId || this.responseActive) {
      this.interruptPending = true
      this.interruptPendingRequestId = requestId
      this.clearResponseTimer()
      this.responseTimer = setTimeout(()=>this.finishInterrupt(), 1200)
      if (this.currentAssistantId) {
        this.updateMessage(this.currentAssistantId, {
          text: this.assistantText(this.currentAssistantId) || "本轮已中断。",
          streaming: false,
        })
      }
    }
    if (notifyServer) this.sendInterruptSignal(requestId)
    this.update({ phase: "listening", visualState: "idle", interrupting: this.interruptPending, error: "", errorCode: null, errorRecoverable: false })
    return true
  }

  clearError() {
    this.update({ error: "", errorCode: null, errorRecoverable: false })
  }

  async retryLastMessage() {
    if (this.responseActive || this.interruptPending || !this.state.lastUserText) return false
    if (this.ws?.readyState !== WebSocket.OPEN&&!window.desktopApp?.textPrompt) await this.connect(false)
    return this.sendText(this.state.lastUserText)
  }

  configureTts(ttsOptions: Record<string, unknown>) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false
    try {
      this.ws.send(JSON.stringify({ type: "tts.configure", tts_options: ttsOptions }))
      return true
    } catch {
      return false
    }
  }

  async setSleeping(sleeping: boolean) {
    if(mobile){if(sleeping)await this.muteMicrophone();return}
    try {
      await window.desktopApp?.setVoiceSleeping?.(sleeping)
      this.update({ sleeping, phase: sleeping ? "sleeping" : "listening", visualState: sleeping ? "sleeping" : "waking", error: "", errorCode: null, errorRecoverable: false })
    } catch (error) {
      const normalized = normalizeRealtimeError({ type: "error", message: String(error instanceof Error ? error.message : error) })
      this.update({ connection: "error", phase: "error", visualState: "error", error: normalized.message, errorCode: normalized.code, errorRecoverable: normalized.retryable })
    }
  }

  private async playChunk(data: string, sampleRate: number, requestId: string) {
    if (!data) return
    const epoch = this.playbackEpoch
    const speechEnd = this.speechEndAt
    await this.ensurePlayback()
    if (!this.playbackContext || epoch !== this.playbackEpoch) return
    const pcm = decodeBase64PcmF32(data)
    if (!pcm.length) return
    const buffer = this.playbackContext.createBuffer(1, pcm.length, sampleRate)
    buffer.copyToChannel(pcm, 0)
    const source = this.playbackContext.createBufferSource()
    source.buffer = buffer
    source.connect(this.playbackAnalyser || this.playbackContext.destination)
    if (this.playbackGap !== null) {
      clearTimeout(this.playbackGap)
      this.playbackGap = null
    } else if (!this.playbackSources.size) {
      this.reportPlayback(true)
    }
    if (this.state.phase !== "speaking") this.update({ phase: "speaking", visualState: "speaking" })
    this.playbackSources.add(source)
    source.onended = () => {
      if (!this.playbackSources.delete(source) || this.playbackSources.size) return
      if(this.playbackWatch!==null)clearTimeout(this.playbackWatch)
      this.playbackWatch=null
      const finish = () => {
        this.playbackGap = null
        if (this.playbackSources.size || epoch !== this.playbackEpoch) return
        this.reportPlayback(false)
        this.endPlayout()
      }
      // One late packet should not reset the turn detector and flash the island.
      if (this.currentAssistantId) this.playbackGap = setTimeout(finish, 115)
      else finish()
    }
    const startAt = Math.max(this.playbackContext.currentTime + 0.012, this.playbackNextTime || 0)
    source.start(startAt)
    if (requestId && requestId !== this.lastTimedRequest && speechEnd !== null && this.ws?.readyState === WebSocket.OPEN) {
      this.lastTimedRequest = requestId
      this.speechEndAt = null
      const delay = startAt - this.playbackContext.currentTime + (this.playbackContext.outputLatency || 0)
      this.ws.send(JSON.stringify({ type: "playback.scheduled", request_id: requestId,
        estimated_playback_ms: Math.round(performance.now() - speechEnd + delay * 1000) }))
    }
    this.playbackNextTime = startAt + buffer.duration
    // Suspended windows can miss an AudioBufferSourceNode's ended notification.
    if(this.playbackWatch!==null)clearTimeout(this.playbackWatch)
    const checkEnd=()=>{
      if(epoch!==this.playbackEpoch||!this.playbackSources.size||!this.playbackContext)return
      const left=this.playbackNextTime-this.playbackContext.currentTime
      if(left>0 && this.playbackContext.state==="running"){
        this.playbackWatch=setTimeout(checkEnd,left*1000+100)
        return
      }
      this.stopPlayback()
      this.endPlayout()
    }
    this.playbackWatch=setTimeout(checkEnd,Math.max(0,this.playbackNextTime-this.playbackContext.currentTime)*1000+250)
  }

  private endPlayout() {
    if (this.state.phase !== "speaking") return
    // A pause between TTS phrases must leave Stop usable until the server settles.
    this.update(this.responseActive ? {phase:"thinking", visualState:"thinking"} : {phase:"listening", visualState:"idle"})
  }

  private duckPlayback(active: boolean) {
    this.ducked = active
    if (!this.playbackGain || !this.playbackContext) return
    const gain = this.playbackGain.gain
    const now = this.playbackContext.currentTime
    gain.cancelScheduledValues(now)
    gain.setTargetAtTime(this.state.volume * (active ? 0.35 : 1), now, active ? 0.018 : 0.045)
  }

  private reportPlayback(active: boolean) {
    if (!active) this.duckPlayback(false)
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type: "playback.state", active }))
    }
  }

  private stopPlayback() {
    this.playbackEpoch++
    if(this.playbackWatch!==null)clearTimeout(this.playbackWatch)
    this.playbackWatch=null
    if (this.playbackSources.size || this.playbackGap !== null) this.reportPlayback(false)
    if (this.playbackGap !== null) clearTimeout(this.playbackGap)
    this.playbackGap = null
    for (const source of this.playbackSources) {
      try { source.stop() } catch { /* already ended */ }
    }
    this.playbackSources.clear()
    this.playbackNextTime = this.playbackContext?.currentTime || 0
  }

  private async releaseMicrophone() {
    this.micProcessor?.disconnect()
    if (this.micProcessor && "port" in this.micProcessor) this.micProcessor.port.close()
    else if (this.micProcessor) this.micProcessor.onaudioprocess = null
    this.micSource?.disconnect()
    const context = this.micContext
    this.micStream?.getTracks().forEach((track) => track.stop())
    this.micProcessor = null
    this.micSource = null
    this.micContext = null
    this.micStream = null
    if (context && context.state !== "closed") await context.close().catch(() => undefined)
  }

  async shutdownRenderer() {
    this.clearResponseTimer()
    this.responseActive = false
    this.interruptPending = false
    this.interruptPendingRequestId = null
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
