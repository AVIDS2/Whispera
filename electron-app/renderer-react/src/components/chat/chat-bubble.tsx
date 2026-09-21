import { useMemo } from "react"
import { 
  Bot, 
  Disc, 
  Play, 
  Monitor, 
  Terminal, 
  Loader2
} from "lucide-react"
import { JarvisLogo } from "@/components/ui/jarvis-logo"
import { cn } from "@/lib/utils"
import type { ConversationMessage } from "@/lib/realtime-store"

type ChatBubbleProps = {
  message: ConversationMessage
}

export function ChatBubble({ message }: ChatBubbleProps) {
  const isUser = message.role === "user"
  const isSystem = message.role === "system"

  const toolMeta = useMemo(() => {
    if (!message.text) return null
    if (message.text.includes("[Music]") || message.text.includes("播放音乐") || message.text.includes("🎵")) {
      return { type: "music", title: "网易云音乐", status: "已点播" }
    }
    if (message.text.includes("[Screen]") || message.text.includes("屏幕操作") || message.text.includes("截图")) {
      return { type: "screen", title: "桌面视知觉", status: "分析完成" }
    }
    if (message.text.includes("[Subagent]") || message.text.includes("后台任务") || message.text.includes("子代理")) {
      return { type: "task", title: "后台协同任务", status: "执行中" }
    }
    return null
  }, [message.text])

  if (isSystem) {
    return (
      <div className="flex w-full items-center justify-center py-2">
        <div className="flex items-center gap-1.5 rounded-full bg-muted/40 px-3 py-1 text-xs text-muted-foreground backdrop-blur-md">
          <JarvisLogo className="size-3 text-primary/70" />
          <span>{message.text}</span>
        </div>
      </div>
    )
  }

  return (
    <div
      className={cn(
        "group flex w-full flex-col gap-1.5 py-1.5 transition-all",
        isUser ? "items-end" : "items-start"
      )}
    >
      <div className="flex items-center gap-2 px-1 text-[11px] font-medium text-muted-foreground/60">
        {!isUser && <span className="flex items-center gap-1 text-primary/80"><Bot className="size-3" />Jarvis</span>}
        {isUser && <span>你</span>}
        <span className="text-[10px] tabular-nums">
          {new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" }).format(message.createdAt)}
        </span>
      </div>

      <div
        className={cn(
          "relative max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed transition-all",
          isUser
            ? "bg-primary text-primary-foreground shadow-sm selection:bg-background selection:text-foreground"
            : "border border-border/40 bg-card/60 text-card-foreground shadow-sm backdrop-blur-md",
          message.error && "border-destructive/50 bg-destructive/10 text-destructive"
        )}
      >
        {/* 富工具交互卡片扩展 */}
        {toolMeta && (
          <div className="mb-2.5 overflow-hidden rounded-xl border border-border/50 bg-background/50 p-2.5 shadow-xs backdrop-blur-sm">
            {toolMeta.type === "music" && (
              <div className="flex items-center gap-3">
                <div className="relative flex size-10 items-center justify-center rounded-lg bg-red-500/10 text-red-500">
                  <Disc className="size-6 animate-[spin_4s_linear_infinite]" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">云音乐声学流</p>
                  <p className="truncate text-[11px] text-muted-foreground">已开启沉浸背景播放</p>
                </div>
                <div className="flex size-7 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <Play className="size-3.5 fill-current" />
                </div>
              </div>
            )}
            {toolMeta.type === "screen" && (
              <div className="flex items-center gap-3">
                <div className="flex size-10 items-center justify-center rounded-lg bg-sky-500/10 text-sky-500">
                  <Monitor className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">屏幕感知操作</p>
                  <p className="truncate text-[11px] text-muted-foreground">已捕获活动视窗上下文</p>
                </div>
                <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-400">
                  已解析
                </span>
              </div>
            )}
            {toolMeta.type === "task" && (
              <div className="flex items-center gap-3">
                <div className="flex size-10 items-center justify-center rounded-lg bg-amber-500/10 text-amber-500">
                  <Terminal className="size-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold">Pi Agent 子任务</p>
                  <p className="truncate text-[11px] text-muted-foreground">后台调度与执行中</p>
                </div>
                <Loader2 className="size-4 animate-spin text-amber-500" />
              </div>
            )}
          </div>
        )}

        <div className="whitespace-pre-wrap break-words">{message.text}</div>

        {/* 流式生成动画指示器 */}
        {message.streaming && (
          <span className="ml-1 inline-flex items-center gap-1 align-baseline">
            <span className="size-1.5 animate-bounce rounded-full bg-primary/70 [animation-delay:-0.3s]" />
            <span className="size-1.5 animate-bounce rounded-full bg-primary/70 [animation-delay:-0.15s]" />
            <span className="size-1.5 animate-bounce rounded-full bg-primary/70" />
          </span>
        )}
      </div>
    </div>
  )
}
