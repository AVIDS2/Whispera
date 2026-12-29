import { useEffect, useState } from "react"
import { Illustration } from "./api-controls"
import { Check, CircleAlert, Plus, RotateCcw, X, MessageSquareText, Pencil } from "lucide-react"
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
  const [filter,setFilter]=useState("")
  const filtered=runtime.sessions.filter(s=>(s.sessionName||(s.sessionId==="jarvis-default"?"主会话":"新会话")).toLowerCase().includes(filter.trim().toLowerCase()))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const busy = saving || runtime.sessionsLoading || runtime.interrupting ||
    ["asr", "speaking", "thinking"].includes(runtime.phase)

  useEffect(() => {
    void store.loadSessions()
  }, [store])

  const run = async (action: () => Promise<unknown>) => {
    if (busy) return
    setSaving(true)
    setError("")
    try {
      if (await action() === false) throw new Error("无法切换会话，请稍后再试。")
      setRenamingId(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : "会话操作失败，请重试。")
    } finally {
      setSaving(false)
    }
  }

  const commitRename = () => {
    if (renamingId && renameText.trim()) void run(() => store.renameSession(renamingId, renameText.trim()))
  }

  const onRename = (id: string, current: string) => {
    setRenamingId(id)
    setRenameText(current === "主会话" ? "" : current)
  }

  return (
    <div className="session-options">
      <header className="material-intro">
        <div><h2>会话记录</h2><span>{runtime.sessionsLoading?"正在同步…":runtime.sessions.length?"共 "+runtime.sessions.length+" 个会话":"从一个新话题开始"}</span></div>
        <Illustration kind="text"/>
      </header>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          disabled={busy}
          onClick={() => void run(() => store.createSession())}
        >
          <Plus data-icon="inline-start" />新建会话
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="flex-1"
          disabled={busy || !runtime.sessionId || runtime.sessionId === "jarvis-default"}
          title="以交接摘要重建当前上下文，旧分支保留可恢复"
          onClick={() => void run(() => store.rebaseSession())}
        >
          <RotateCcw data-icon="inline-start" />重建上下文
        </Button>
      </div>

      {error || runtime.sessionError ? (
        <p className="flex items-center gap-1.5 text-[11px] text-amber-600 dark:text-amber-400">
          <CircleAlert className="size-3.5" /> {error || runtime.sessionError}
        </p>
      ) : null}

      {!!runtime.sessions.length && <h3>全部会话</h3>}
      {(runtime.sessions.length>1||filter)&&<input className="session-search" aria-label="搜索会话" placeholder="搜索会话名称" type="search" value={filter} onChange={e=>setFilter(e.target.value)}/>}
      {runtime.sessions.length>0&&!filtered.length&&<p className="pane-note">没有找到匹配的会话。</p>}
      <ItemGroup className="gap-1.5">
        {runtime.sessions.length === 0 ? (
          <p className="pane-note py-6 text-center">
            {runtime.sessionsLoading ? "正在读取会话…" : "发出第一条消息后，会话将显示在这里。"}
          </p>
        ) : (
          filtered.map((session) => {
            const active = session.sessionId === runtime.sessionId
            const isDefault = session.sessionId === "jarvis-default"
            if (renamingId === session.sessionId) return (
              <div key={session.sessionId} className="flex items-center gap-2 py-2">
                <Input autoFocus aria-label="会话名称" value={renameText} maxLength={80} placeholder="会话名称"
                  onChange={(e) => setRenameText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return
                    if (e.key === "Enter") commitRename()
                    if (e.key === "Escape") {
                      e.stopPropagation()
                      setRenamingId(null)
                    }
                  }}
                />
                <Button size="icon-sm" aria-label="保存名称" onClick={commitRename} disabled={busy || !renameText.trim()}><Check /></Button>
                <Button size="icon-sm" variant="ghost" aria-label="取消重命名" onClick={() => setRenamingId(null)}><X /></Button>
              </div>
            )
            return (
              <Item key={session.sessionId} size="sm" variant={active ? "outline" : "default"} className={cn(active && "border-primary/50")}>
                <button
                  type="button"
                  aria-current={active ? "true" : undefined}
                  className="flex min-w-0 flex-1 items-center gap-2 text-start"
                  disabled={busy}
                  onClick={() => {
                    if (!active) void run(() => store.selectSession(session.sessionId))
                  }}
                >
                  <MessageSquareText className="session-glyph"/>
                  <ItemContent className="min-w-0 overflow-hidden">
                    <ItemTitle className="block max-w-full truncate font-medium">
                      {session.sessionName || (isDefault ? "主会话" : "新会话")}
                    </ItemTitle>
                    <span className="text-[10px] text-muted-foreground">
                      {isDefault ? "默认会话" : `${session.messageCount ?? 0} 条消息`}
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
                    className="h-8 rounded-full px-2.5 text-xs text-muted-foreground hover:text-foreground"
                    disabled={busy}
                    onClick={() => onRename(session.sessionId, session.sessionName || (isDefault ? "主会话" : "新会话"))}
                  >
                    <Pencil aria-hidden="true"/><span className="sr-only">重命名</span>
                  </Button>
                </ItemActions>
              </Item>
            )
          })
        )}
      </ItemGroup>

      {!!runtime.sessions.length && <p className="pane-note">重建上下文后会从摘要继续对话，原记录仍保留在本机。</p>}
    </div>
  )
}
