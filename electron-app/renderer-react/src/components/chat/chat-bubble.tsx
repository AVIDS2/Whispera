import { Bot } from "lucide-react"
import { JarvisLogo } from "@/components/ui/jarvis-logo"
import { cn } from "@/lib/utils"
import type { ConversationMessage } from "@/lib/realtime-store"

type ChatBubbleProps = {
  message: ConversationMessage
}

export function ChatBubble({ message }: ChatBubbleProps) {
  const isUser = message.role === "user"
  const isSystem = message.role === "system"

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
        {message.tool && (
          <div className="mb-1 text-xs text-muted-foreground" role="status">
            {message.tool.name} · {message.tool.status}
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
