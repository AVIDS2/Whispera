import { useEffect, useRef, useState } from "react"
import {
  Activity,
  ArrowUp,
  BrainCircuit,
  CircleStop,
  Headphones,
  LayoutDashboard,
  Maximize2,
  Mic,
  Minus,
  Moon,
  MoreHorizontal,
  Sparkles,
  Sun,
  Wifi,
  X,
} from "lucide-react"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { realtimeStore, useRealtimeStore, type ConversationMessage, type RuntimeState } from "@/lib/realtime-store"

type Panel = "overview" | "model" | "extensions" | "activity"

const panelItems: Array<{ id: Panel; label: string; icon: typeof LayoutDashboard }> = [
  { id: "overview", label: "总览", icon: LayoutDashboard },
  { id: "model", label: "模型与声音", icon: BrainCircuit },
  { id: "extensions", label: "扩展能力", icon: Sparkles },
  { id: "activity", label: "活动记录", icon: Activity },
]

function App() {
  const runtime = useRealtimeStore()
  const [draft, setDraft] = useState("")
  const [panel, setPanel] = useState<Panel>("overview")
  const [modelDialogOpen, setModelDialogOpen] = useState(false)
  const [isSending, setIsSending] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const latestMessageText = runtime.messages.at(-1)?.text

  useEffect(() => {
    void realtimeStore.bootstrap()
  }, [])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
  }, [runtime.messages.length, latestMessageText])

  useEffect(() => {
    const visualState = { mode: runtime.visualState }
    ;(window as Window & { __whisperaVisualState?: { mode: string } }).__whisperaVisualState = visualState
    window.dispatchEvent(new CustomEvent("whispera:orb-state", { detail: visualState }))
  }, [runtime.visualState])

  const sendMessage = async () => {
    const text = draft.trim()
    if (!text || isSending) return
    setIsSending(true)
    try {
      if (runtime.connection !== "live") await realtimeStore.connect(false)
      if (realtimeStore.sendText(text)) setDraft("")
    } finally {
      setIsSending(false)
    }
  }

  const connectVoice = async () => {
    if (runtime.connection === "live") {
      realtimeStore.interrupt()
      return
    }
    await realtimeStore.connect(true)
  }

  const statusLabel = runtime.connection === "live"
    ? runtime.sleeping ? "待机中" : "实时连接"
    : runtime.connection === "connecting" ? "连接中"
      : runtime.connection === "error" ? "连接异常" : "未连接"

  return (
    <TooltipProvider>
      <SidebarProvider defaultOpen>
        <div className="jarvis-shell flex h-svh w-full overflow-hidden">
          <Sidebar collapsible="icon" variant="sidebar" className="border-r border-sidebar-border/70 bg-sidebar/75 backdrop-blur-xl">
            <SidebarHeader className="p-3">
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton size="lg" className="data-[state=expanded]:bg-sidebar-accent/70">
                    <span className="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                      <Sparkles data-icon="inline-start" className="size-4" />
                    </span>
                    <span className="grid flex-1 text-left leading-tight">
                      <span className="truncate font-semibold tracking-tight">Jarvis</span>
                      <span className="truncate text-[11px] text-muted-foreground">Realtime voice agent</span>
                    </span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarHeader>
            <SidebarContent>
              <SidebarGroup>
                <SidebarGroupLabel>工作台</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {panelItems.map(({ id, label, icon: Icon }) => (
                      <SidebarMenuItem key={id}>
                        <SidebarMenuButton isActive={panel === id} onClick={() => setPanel(id)} tooltip={label}>
                          <Icon data-icon="inline-start" />
                          <span>{label}</span>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>
            <SidebarFooter className="p-3">
              <div className="rounded-xl border border-sidebar-border/70 bg-background/60 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">语音链路</span>
                  <span className={`size-2 rounded-full ${runtime.connection === "live" ? "bg-emerald-500" : "bg-muted-foreground/40"}`} aria-label={statusLabel} />
                </div>
                <p className="mt-1 truncate font-medium text-foreground">{runtime.backend.asrMode} ASR · {runtime.backend.ttsMode} TTS</p>
              </div>
            </SidebarFooter>
          </Sidebar>

          <SidebarInset className="min-w-0 bg-transparent">
            <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border/70 bg-background/65 px-4 backdrop-blur-xl">
              <SidebarTrigger className="-ml-1" aria-label="打开导航" />
              <Separator orientation="vertical" className="h-5" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold tracking-tight">语音工作台</p>
                <p className="truncate text-xs text-muted-foreground">持久上下文 · {runtime.sessionId || "准备会话"}</p>
              </div>
              <Badge variant={runtime.connection === "live" ? "default" : "secondary"} className="hidden gap-1.5 sm:inline-flex">
                <Wifi className="size-3" />
                {statusLabel}
              </Badge>
              <Tooltip>
                <TooltipTrigger render={<Button variant="outline" size="sm" onClick={() => void connectVoice()} disabled={runtime.connection === "connecting"} />}>
                  {runtime.connection === "live" ? <CircleStop data-icon="inline-start" /> : <Mic data-icon="inline-start" />}
                  <span className="hidden md:inline">{runtime.connection === "live" ? "打断" : "开始语音"}</span>
                </TooltipTrigger>
                <TooltipContent>{runtime.connection === "live" ? "打断当前播报" : "连接实时语音"}</TooltipContent>
              </Tooltip>
              <AlertDialog>
                <AlertDialogTrigger render={<Button variant="ghost" size="icon" aria-label={runtime.sleeping ? "唤醒" : "进入待机"} />}>
                  {runtime.sleeping ? <Sun /> : <Moon />}
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{runtime.sleeping ? "唤醒实时助手？" : "让助手进入待机？"}</AlertDialogTitle>
                    <AlertDialogDescription>
                      待机只暂停唤醒前的语音回应，不会清除当前持久上下文。说“{runtime.backend.wakeWordPhrase}”即可唤醒。
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>取消</AlertDialogCancel>
                    <AlertDialogAction onClick={() => void realtimeStore.setSleeping(!runtime.sleeping)}>
                      {runtime.sleeping ? "唤醒" : "进入待机"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
              <Tooltip>
                <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="窗口最小化" onClick={() => void window.desktopWindow?.minimize?.()} />}>
                  <Minus />
                </TooltipTrigger>
                <TooltipContent>最小化窗口</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="切换窗口大小" onClick={() => void window.desktopWindow?.toggleMaximize?.()} />}>
                  <Maximize2 />
                </TooltipTrigger>
                <TooltipContent>最大化 / 还原</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="隐藏窗口" onClick={() => void window.desktopWindow?.close?.()} />}>
                  <X />
                </TooltipTrigger>
                <TooltipContent>隐藏窗口到托盘</TooltipContent>
              </Tooltip>
            </header>

            <main className="grid min-h-0 flex-1 grid-cols-1 gap-0 lg:grid-cols-[minmax(0,1fr)_minmax(360px,460px)]">
              <section className="relative min-h-[420px] overflow-hidden border-b border-border/70 lg:border-b-0 lg:border-r" aria-label="助手状态">
                <CharacterHost phase={runtime.phase} />
                {panel !== "overview" ? <WorkbenchPanel panel={panel} runtime={runtime} onOpenModel={() => setModelDialogOpen(true)} /> : null}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center px-6 pb-5">
                  <div className="flex items-center gap-2 rounded-full border border-border/70 bg-background/75 px-3 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur-xl">
                    <span className={`size-1.5 rounded-full ${runtime.phase === "error" ? "bg-destructive" : runtime.phase === "speaking" ? "bg-sky-500" : "bg-emerald-500"}`} />
                    <span>{phaseLabel(runtime.phase, runtime.sleeping)}</span>
                    <span className="text-border">/</span>
                    <span>{runtime.backend.llmModel || "模型未配置"}</span>
                  </div>
                </div>
              </section>

              <section className="flex min-h-0 flex-col bg-background/72 backdrop-blur-xl" aria-label="对话流">
                <div className="flex items-center justify-between gap-3 border-b border-border/70 px-5 py-4">
                  <div>
                    <p className="text-sm font-semibold tracking-tight">对话流</p>
                    <p className="text-xs text-muted-foreground">同一上下文持续维护，可随时切换会话</p>
                  </div>
                  <Button variant="ghost" size="icon" aria-label="查看活动记录" onClick={() => setPanel("activity")}>
                    <MoreHorizontal />
                  </Button>
                </div>

                <ScrollArea className="min-h-0 flex-1 px-4">
                  <div className="flex flex-col gap-3 py-5">
                    {runtime.messages.length === 0 ? (
                      <Empty className="min-h-[300px] border-0 bg-transparent">
                        <EmptyHeader>
                          <EmptyMedia variant="icon"><Headphones /></EmptyMedia>
                          <EmptyTitle>准备好听你说话</EmptyTitle>
                          <EmptyDescription>点击“开始语音”，或在下方输入一条消息。</EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    ) : runtime.messages.map((message) => <MessageBubble key={message.id} message={message} />)}
                    <div ref={messagesEndRef} />
                  </div>
                </ScrollArea>

                <div className="border-t border-border/70 p-4">
                  <Field>
                    <FieldLabel htmlFor="message-composer" className="sr-only">发送消息</FieldLabel>
                    <div className="relative">
                      <Textarea
                        id="message-composer"
                        value={draft}
                        onChange={(event) => setDraft(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                            event.preventDefault()
                            void sendMessage()
                          }
                        }}
                        placeholder="输入消息，或直接说话…"
                        className="min-h-20 resize-none bg-background/80 pr-12 text-sm shadow-none"
                        disabled={isSending}
                      />
                      <Button size="icon" className="absolute right-2 bottom-2" aria-label="发送消息" onClick={() => void sendMessage()} disabled={!draft.trim() || isSending}>
                        <ArrowUp data-icon="inline-start" />
                      </Button>
                    </div>
                    <FieldDescription>Ctrl / ⌘ + Enter 发送 · 语音模式下可直接打断播报</FieldDescription>
                  </Field>
                </div>
              </section>
            </main>

            <footer className="hidden border-t border-border/70 bg-background/65 px-4 py-2 text-xs text-muted-foreground backdrop-blur-xl md:flex md:items-center md:justify-between">
              <span>Jarvis {runtime.appVersion} · Electron React renderer</span>
              <span className="flex items-center gap-3"><span>{runtime.backend.asrMode} ASR</span><span>{runtime.backend.ttsMode} TTS</span><span>{runtime.backend.llmModel || "未配置模型"}</span></span>
            </footer>
          </SidebarInset>
        </div>
      </SidebarProvider>

      <Dialog open={modelDialogOpen} onOpenChange={setModelDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>当前模型与语音</DialogTitle>
            <DialogDescription>这里展示 Electron 主进程返回的实际运行配置，不在 UI 层复制一套配置状态。</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field orientation="horizontal"><FieldLabel>LLM</FieldLabel><Input value={runtime.backend.llmModel || "未配置"} readOnly /></Field>
            <Field orientation="horizontal"><FieldLabel>ASR</FieldLabel><Input value={runtime.backend.asrMode} readOnly /></Field>
            <Field orientation="horizontal"><FieldLabel>TTS</FieldLabel><Input value={runtime.backend.ttsMode} readOnly /></Field>
            <Field orientation="horizontal"><FieldLabel>唤醒词</FieldLabel><Input value={runtime.backend.wakeWordPhrase} readOnly /></Field>
          </FieldGroup>
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  )
}

function WorkbenchPanel({ panel, runtime, onOpenModel }: { panel: Panel; runtime: RuntimeState; onOpenModel: () => void }) {
  const content = {
    model: { eyebrow: "MODEL", title: "模型与声音", description: "显示主进程正在使用的云端链路。", body: <Button variant="outline" size="sm" onClick={onOpenModel}>查看运行配置</Button> },
    extensions: { eyebrow: "EXTENSIONS", title: "扩展能力", description: "扩展由 Agent 动态发现和调用，UI 不复制一份工具注册表。", body: <Badge variant="secondary">桥接层负责能力目录</Badge> },
    activity: { eyebrow: "ACTIVITY", title: "活动记录", description: "当前渲染器已收到的事件摘要。", body: <p className="text-sm text-muted-foreground">{runtime.messages.length} 条对话消息 · {runtime.connection === "live" ? "实时通道在线" : "等待连接"}</p> },
    overview: { eyebrow: "RUNTIME", title: "实时语音工作台", description: "", body: null },
  }[panel]
  return (
    <Card className="absolute top-5 left-5 z-10 w-[min(340px,calc(100%-2.5rem))] border-border/70 bg-card/85 shadow-lg backdrop-blur-xl">
      <CardHeader className="gap-1 pb-3">
        <p className="text-[10px] font-semibold tracking-[0.18em] text-emerald-700 dark:text-emerald-300">{content.eyebrow}</p>
        <CardTitle className="text-base">{content.title}</CardTitle>
        <CardDescription>{content.description}</CardDescription>
      </CardHeader>
      <CardContent>{content.body}</CardContent>
    </Card>
  )
}

function phaseLabel(phase: RuntimeState["phase"], sleeping: boolean) {
  if (sleeping || phase === "sleeping") return "待机中"
  if (phase === "listening") return "正在聆听"
  if (phase === "asr") return "正在转录"
  if (phase === "thinking") return "正在生成"
  if (phase === "speaking") return "正在播报"
  if (phase === "error") return "需要检查"
  return "待命"
}

function MessageBubble({ message }: { message: ConversationMessage }) {
  const isUser = message.role === "user"
  return (
    <article className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[92%] rounded-2xl border px-3.5 py-3 text-sm leading-6 shadow-xs ${isUser ? "border-primary/20 bg-primary/8 text-foreground" : "border-border/70 bg-card/85"}`}>
        <div className="mb-1 flex items-center gap-2 text-[11px] font-medium text-muted-foreground">
          <span>{isUser ? "你" : "Jarvis"}</span>
          {message.streaming ? <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">实时</Badge> : null}
          {message.error ? <Badge variant="destructive" className="h-5 px-1.5 text-[10px]">错误</Badge> : null}
        </div>
        <p className="whitespace-pre-wrap break-words">{message.text || (message.streaming ? "…" : "")}</p>
      </div>
    </article>
  )
}

function FallbackCharacter({ phase }: { phase: RuntimeState["phase"] }) {
  return (
    <div className={`fallback-character fallback-character--${phase}`}>
      <div className="fallback-character__stars" />
      <div className="fallback-character__eyes" aria-hidden="true"><span /><span /></div>
      <div className="fallback-character__signal" aria-hidden="true"><span /><span /><span /></div>
    </div>
  )
}

function CharacterHost({ phase }: { phase: RuntimeState["phase"] }) {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const handleReady = () => setReady(true)
    window.addEventListener("whispera:visual-ready", handleReady)
    if (!(window as Window & { __jarvisCharacterSceneLoaded?: boolean }).__jarvisCharacterSceneLoaded) {
      const script = document.createElement("script")
      script.src = "./character-scene.js"
      script.async = false
      script.onload = () => {
        ;(window as Window & { __jarvisCharacterSceneLoaded?: boolean }).__jarvisCharacterSceneLoaded = true
      }
      script.onerror = () => setReady(false)
      document.head.appendChild(script)
    }
    return () => window.removeEventListener("whispera:visual-ready", handleReady)
  }, [])

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("whispera:orb-state", { detail: { mode: phase } }))
  }, [phase])

  return (
    <div id="sceneBackdrop" className="scene-backdrop" aria-hidden="true">
      {!ready ? <FallbackCharacter phase={phase} /> : null}
    </div>
  )
}

export default App
