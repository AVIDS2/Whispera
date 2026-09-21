import { useState } from "react"
import { Check, CircleAlert, Plus, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Item, ItemActions, ItemContent, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"
import { realtimeStore, useRealtimeStore } from "@/lib/realtime-store"
import { cn } from "@/lib/utils"

export function SessionPanel() {
  const runtime = useRealtimeStore()
  const store = realtimeStore
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameText, setRenameText] = useState("")
  const [busy, setBusy] = useState(false)

  const commitRename = async () => {
    const id = renamingId
    setRenamingId(null)
    if (!id || !renameText.trim()) return
    setBusy(true)
    try {
      await store.renameSession(id, renameText.trim())
    } finally {
      setBusy(false)
    }
  }

  const onRename = (id: string, current: string) => {
    setRenamingId(id)
    setRenameText(current === "主会话" ? "" : current)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          disabled={busy || runtime.sessionsLoading}
          onClick={() => void store.createSession()}
        >
          <Plus data-icon="inline-start" />新建会话
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          disabled={busy || runtime.sessionsLoading || runtime.sessionId === "jarvis-default"}
          title="以交接摘要重建当前上下文，旧分支保留可恢复"
          onClick={() => void store.rebaseSession()}
        >
          <RotateCcw data-icon="inline-start" />重建上下文
        </Button>
      </div>

      {runtime.sessionError ? (
        <p className="flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
          <CircleAlert className="size-3.5" /> {runtime.sessionError}
        </p>
      ) : null}

      <ItemGroup className="gap-1.5">
        {runtime.sessions.length === 0 ? (
          <p className="py-6 text-center text-[11px] text-muted-foreground/60">
            {runtime.sessionsLoading ? "正在读取会话…" : "暂无会话，新建一个开始。"}
          </p>
        ) : (
          runtime.sessions.map((session) => {
            const active = session.sessionId === runtime.sessionId
            const isDefault = session.sessionId === "jarvis-default"
            return (
              <Item key={session.sessionId} size="sm" variant={active ? "outline" : "default"} className={cn(active && "border-primary/50")}>
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-2 text-start"
                  disabled={busy}
                  onClick={() => {
                    if (!active) void store.selectSession(session.sessionId)
                  }}
                >
                  <ItemContent className="min-w-0">
                    <ItemTitle className="truncate font-medium">
                      {session.sessionName || (isDefault ? "主会话" : "新会话")}
                    </ItemTitle>
                    <span className="text-[10px] text-muted-foreground">
                      {isDefault ? "持久默认上下文" : `${session.messageCount ?? 0} 条消息`}
                    </span>
                  </ItemContent>
                  <ItemMedia>
                    {active ? <Check className="size-3.5 text-primary" /> : null}
                  </ItemMedia>
                </button>
                <ItemActions>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 rounded-full px-2.5 text-[10px] text-muted-foreground hover:text-foreground"
                    disabled={busy}
                    onClick={() => onRename(session.sessionId, session.sessionName || (isDefault ? "主会话" : "新会话"))}
                  >
                    重命名
                  </Button>
                </ItemActions>
              </Item>
            )
          })
        )}
      </ItemGroup>

      {renamingId ? (
        <div className="flex items-center gap-2">
          <Input
            autoFocus
            value={renameText}
            maxLength={80}
            placeholder="新名称"
            onChange={(e) => setRenameText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void commitRename()
              if (e.key === "Escape") setRenamingId(null)
            }}
          />
          <Button size="icon-sm" onClick={() => void commitRename()} disabled={busy || !renameText.trim()}>
            <Check className="size-4" />
          </Button>
        </div>
      ) : null}

      <p className="text-[10px] leading-relaxed text-muted-foreground/60">
        默认会话持续保留上下文且不可删除；新建会话是独立上下文。重建上下文会以一条交接摘要从根部分支，旧的会话文件保留在磁盘上可恢复。
      </p>
    </div>
  )
}
