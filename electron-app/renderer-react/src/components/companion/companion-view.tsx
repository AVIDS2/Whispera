import "./companion-panels.css"
import { useState, useRef, useEffect } from "react"
import {
  Mic,
  MicOff,
  Send,
  Settings2,
  MessageSquare,
  Sparkles,
  AudioLines,
  MessagesSquare,
  Moon,
  Sun,
  X,
  Plus,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { JarvisLogo } from "@/components/ui/jarvis-logo"
import { CharacterSettingsPanel, type CharacterAction, type CharacterSettings } from "@/components/character/character-settings"
import { RuntimeSettingsPanel } from "@/components/settings/runtime-settings"
import { SessionPanel } from "@/components/settings/session-panel"
import { ChatBubble } from "@/components/chat/chat-bubble"
import { GrokCharacterHost } from "@/components/character/grok-character-host"
import { realtimeStore, type RuntimeState } from "@/lib/realtime-store"
import { cn } from "@/lib/utils"

type CompanionViewProps = {
  runtime: RuntimeState
  characterSettings: CharacterSettings
  theme: "light" | "dark"
  statusLabel: string
  onThemeChange: (theme: "light" | "dark") => void
  onUpdateCharacterSettings: (settings: Partial<CharacterSettings>) => void
  onTriggerCharacterAction: (action: CharacterAction) => void
}

export function CompanionView({
  runtime,
  characterSettings,
  theme,
  statusLabel,
  onThemeChange,
  onUpdateCharacterSettings,
  onTriggerCharacterAction,
}: CompanionViewProps) {
  const [chatOpen, setChatOpen] = useState(false)
  const [inputText, setInputText] = useState("")
  const [creating, setCreating] = useState(false)
  const [sessionIssue, setSessionIssue] = useState("")
  const [starting, setStarting] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)

  const isConnected = runtime.connection === "live"
  const isSleeping = runtime.sleeping || runtime.phase === "sleeping"
  const isSpeaking = runtime.phase === "speaking"
  const isListening = runtime.phase === "listening"
  const isThinking = runtime.phase === "thinking" || runtime.phase === "asr"
  const isBusy = runtime.interrupting || isThinking || isSpeaking
  // 未连接时胶囊岛必须回答"如何开启对话"：把整个岛收拢成一个显眼的主行动按钮。
  const needsStart = !isConnected && runtime.connection !== "connecting"

  const startConversation = () => {
    if (starting || runtime.connection === "connecting") return
    setStarting(true)
    void realtimeStore
      .connect(true)
      .catch(() => undefined)
      .finally(() => setStarting(false))
  }

  const lastMessageText = runtime.messages[runtime.messages.length - 1]?.text
  // 自动滚动聊天到底部
  useEffect(() => {
    if (chatOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [chatOpen, runtime.messages.length, lastMessageText])

  const handleSend = () => {
    const text = inputText.trim()
    if (!text || isBusy) return
    if (realtimeStore.sendText(text)) setInputText("")
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      handleSend()
    }
  }

  const toggleSleep = () => {
    void realtimeStore.setSleeping(!isSleeping)
  }

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground select-none">
      {/* 顶部极简沉浸拖拽控制栏 */}
      <header className="app-drag-region z-30 flex h-12 w-full shrink-0 items-center justify-between px-4 transition-colors">
        {/* 左侧：品牌与状态标识 */}
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 items-center justify-center rounded-xl bg-primary/10 text-primary shadow-xs">
            <JarvisLogo className="size-4" />
          </div>
          <span className="text-xs font-bold tracking-wider uppercase opacity-85">Jarvis</span>
          <span className="text-[10px] text-muted-foreground/40">•</span>
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "size-2 rounded-full transition-all duration-500",
                isConnected ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]" : "bg-muted-foreground/40"
              )}
            />
            <span className="text-[11px] font-medium text-muted-foreground">{statusLabel}</span>
          </div>
        </div>

        {/* 右侧：快捷工具项 */}
        <div className="app-no-drag flex items-center gap-1">
          {/* 主题切换 */}
          <Button
            variant="ghost"
            size="icon-xs"
            className="rounded-full text-muted-foreground hover:text-foreground"
            onClick={() => onThemeChange(theme === "dark" ? "light" : "dark")}
            title="切换界面主题"
          >
            {theme === "dark" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          </Button>

          {/* 会话新建 */}
          <Button
            variant="ghost"
            size="icon-xs"
            className="rounded-full text-muted-foreground hover:text-foreground"
            disabled={creating || isBusy || starting}
            onClick={async () => {
              setCreating(true)
              setSessionIssue("")
              try {
                await realtimeStore.bootstrap()
                await realtimeStore.createSession()
              } catch {
                setSessionIssue("新建会话失败，请检查服务连接。")
              } finally {
                setCreating(false)
              }
            }}
            title="开启新对话上下文"
          >
            <Plus className="size-3.5" />
          </Button>

          {/* 角色 / 运行环境 / 会话 设置抽屉 */}
          <Sheet onOpenChange={(open) => { if (open) void realtimeStore.bootstrap() }}>
            <SheetTrigger render={
              <Button
                variant="ghost"
                size="icon-xs"
                className="rounded-full text-muted-foreground hover:text-foreground"
                title="角色、运行环境与会话设置"
              >
                <Settings2 className="size-3.5" />
              </Button>
            } />
            <SheetContent side="right" className="companion-pane app-no-drag">
              <SheetHeader className="pane-header">
                <SheetTitle className="flex items-center gap-2 text-sm font-semibold">
                  <Settings2 className="size-4" />
                  设置
                </SheetTitle>
              </SheetHeader>
              <Tabs defaultValue="character" className="pane-tabs min-h-0 flex-1 gap-0">
                <TabsList className="pane-nav">
                  <TabsTrigger value="character"><Sparkles />角色</TabsTrigger>
                  <TabsTrigger value="runtime"><AudioLines />模型与语音</TabsTrigger>
                  <TabsTrigger value="sessions"><MessagesSquare />会话</TabsTrigger>
                </TabsList>
                <TabsContent value="character" className="pane-page">
                  <CharacterSettingsPanel
                    settings={characterSettings}
                    onSettingsChange={onUpdateCharacterSettings}
                    onAction={onTriggerCharacterAction}
                  />
                </TabsContent>
                <TabsContent value="runtime" className="pane-page">
                  <RuntimeSettingsPanel />
                </TabsContent>
                <TabsContent value="sessions" className="pane-page">
                  <SessionPanel />
                </TabsContent>
              </Tabs>
            </SheetContent>
          </Sheet>
        </div>
      </header>

      {sessionIssue && (
        <button className="absolute top-14 right-4 z-30 flex items-center gap-2 rounded-full bg-muted px-4 py-2 text-xs"
          onClick={() => setSessionIssue("")}>{sessionIssue}<X className="size-3" /></button>
      )}

      {/* 核心舞台：Grok-Bot 39态数字生命主体 */}
      <main className="relative flex-1 flex flex-col items-center justify-center p-0">
        {/* 背景环形光晕 */}
        <div
          className={cn(
            "presence-ambient-halo",
            isSleeping
              ? "presence-ambient-halo--sleeping"
              : runtime.phase === "error"
              ? "presence-ambient-halo--error"
              : isSpeaking
              ? "presence-ambient-halo--speaking"
              : isThinking
              ? "presence-ambient-halo--thinking"
              : isListening
              ? "presence-ambient-halo--listening"
              : "presence-ambient-halo--idle"
          )}
        />

        {/* 角色全尺寸挂载区域 */}
        <div className="relative size-full max-h-[680px] max-w-[680px] flex items-center justify-center">
          <GrokCharacterHost phase={runtime.phase} />
        </div>

        {/* 悬浮灵动交互胶囊岛 (Dynamic Island / Action Bar) */}
        <div className="absolute bottom-6 z-20 flex flex-col items-center gap-2.5">
          {needsStart ? (
            <>
              <Button
                size="lg"
                className="h-12 rounded-full px-6 text-sm shadow-2xl ring-2 ring-primary/30 transition-transform hover:scale-[1.02] active:scale-95"
                onClick={startConversation}
                disabled={starting || runtime.connection === "connecting"}
              >
                <Mic className="size-4" />
                {starting || runtime.connection === "connecting" ? "正在连接…" : "开始语音对话"}
              </Button>
              <p className="text-[11px] text-muted-foreground/70">
                启动后持续聆听，直接开口说话即可；文字输入在对话记录里。
              </p>
            </>
          ) : (
            <>
              {isConnected && !isSleeping && runtime.messages.length === 0 ? (
                <p className="text-[11px] text-muted-foreground/70">直接开口说话 · 或点右侧气泡打开文字输入</p>
              ) : null}
              <div className="flex items-center gap-2 rounded-full border border-border/40 bg-background/80 p-1.5 shadow-2xl backdrop-blur-xl transition-all hover:border-border/80">
                {/* 语音开关 / 待机状态切换 */}
                <Button
                  variant={isSleeping ? "outline" : "default"}
                  size="icon"
                  className={cn(
                    "rounded-full transition-transform active:scale-95 shadow-xs",
                    !isSleeping && isSpeaking && "animate-pulse ring-2 ring-sky-500/50",
                    !isSleeping && isListening && "ring-2 ring-emerald-500/50"
                  )}
                  onClick={toggleSleep}
                  title={isSleeping ? "唤醒 Jarvis" : "休眠 Jarvis"}
                >
                  {isSleeping ? <MicOff className="size-4 text-muted-foreground" /> : <Mic className="size-4" />}
                </Button>

                {/* 灵动状态文本指示 */}
                <div className="flex flex-col px-2 min-w-[120px]">
                  <span className="text-xs font-semibold leading-tight">
                    {isSleeping
                      ? "已休眠 (待唤醒)"
                      : isSpeaking
                      ? "Jarvis 正在回应"
                      : isThinking
                      ? "正在思考..."
                      : isListening
                      ? "正在聆听中..."
                      : "随时待命"}
                  </span>
                  <span className="text-[10px] text-muted-foreground truncate">
                    {runtime.backend.llmModel || "Jarvis"}
                  </span>
                </div>

                {/* 展开/收起对话面板按钮 */}
                <Button
                  variant={chatOpen ? "secondary" : "ghost"}
                  size="icon"
                  className="relative rounded-full text-muted-foreground hover:text-foreground"
                  onClick={() => setChatOpen(!chatOpen)}
                  title={chatOpen ? "收起对话流" : "查看对话记录"}
                >
                  <MessageSquare className="size-4" />
                  {runtime.messages.length > 0 && !chatOpen && (
                    <span className="absolute top-1.5 right-1.5 flex size-2">
                      <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-75" />
                      <span className="relative inline-flex size-2 rounded-full bg-primary" />
                    </span>
                  )}
                </Button>
              </div>
            </>
          )}
        </div>
      </main>

      {/* 悬浮沉浸式对话流抽屉 / 弹层 */}
      {chatOpen && (
        <div className="chat-pane absolute inset-x-4 top-14 bottom-24 z-20 mx-auto flex max-w-2xl flex-col overflow-hidden rounded-3xl border border-border/50 bg-background/85 shadow-2xl backdrop-blur-2xl animate-in fade-in zoom-in-95 duration-200">
          {/* 对话弹层顶栏 */}
          <div className="flex h-11 items-center justify-between border-b border-border/40 px-4">
            <div className="flex items-center gap-2">
              <MessageSquare className="size-4 text-primary" />
              <span className="text-xs font-semibold">对话记录</span>
              <Badge variant="outline" className="text-[10px] py-0 px-1.5">
                {runtime.messages.length} 条
              </Badge>
            </div>
            <Button
              variant="ghost"
              size="icon-xs"
              className="rounded-full text-muted-foreground hover:text-foreground"
              aria-label="关闭对话记录"
              onClick={() => setChatOpen(false)}
            >
              <X className="size-3.5" />
            </Button>
          </div>

          {/* 消息滚动列表 */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-2">
            {runtime.messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-muted-foreground/60">
                <JarvisLogo className="mb-2 size-8 stroke-[1.5] text-primary/40" />
                <p className="text-xs">开始一段对话</p>
                <p className="text-[11px] mt-0.5">直接说话，或在下方输入消息</p>
              </div>
            ) : (
              runtime.messages.map((message) => (
                <ChatBubble key={message.id} message={message} />
              ))
            )}
          </div>

          {/* 底部极简文本输入框 */}
          <div className="border-t border-border/40 p-2.5 bg-background/50">
            <div className="flex items-center gap-2 rounded-2xl border border-border/60 bg-muted/30 px-3 py-1.5 focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-primary/20">
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={isBusy ? "Jarvis 正在生成回应..." : "输入消息并回车..."}
                disabled={isBusy}
                className="min-w-0 flex-1 bg-transparent text-sm outline-hidden placeholder:text-muted-foreground/60"
              />
              <Button
                variant="ghost"
                size="icon-xs"
                className="size-6 rounded-full text-primary disabled:opacity-40"
                aria-label="发送消息"
                onClick={handleSend}
                disabled={!inputText.trim() || isBusy}
              >
                <Send className="size-3" />
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
