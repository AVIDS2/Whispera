import {DevicePicker} from "./device-picker"
import {deviceCards} from "./devices"
import {useRealtimeStore} from "@/lib/realtime-store"
import { TaskCenter } from "./task-center"
import { useEffect, useRef, useState } from "react"
import { ArrowUpRight, Smartphone } from "lucide-react"
import type { MeshInfo } from "@/lib/realtime-store"


export function useMesh(open: boolean, onControl: (kind: "resume" | "stop") => void) {
  const callback = useRef(onControl)
  callback.current = onControl
  const [info, setInfo] = useState<MeshInfo | null>(null)
  const lastCommand = useRef("")
  useEffect(() => {
    const status = window.desktopApp?.meshStatus
    if (!status) return
    let stopped = false
    let timer = 0
    const refresh = async () => {
      const next = !document.hidden ? await status().catch(() => null) : null
      if (stopped) return
      if (!document.hidden) {
        setInfo(old=>JSON.stringify(old)===JSON.stringify(next)?old:next)
        if (next?.command && next.command.id !== lastCommand.current) {
          lastCommand.current = next.command.id
          callback.current(next.command.kind)
        }
      }
      timer = window.setTimeout(refresh, next?.environment?.c3 ? 800 : open ? 3500 : 7500)
    }
    void refresh()
    return () => { stopped = true; clearTimeout(timer) }
  }, [open])
  return info
}

export function MeshPanel({ info,entry,ask }: { ask:()=>void; entry?:{tab:string}; info: MeshInfo | null }) {
  const [error, setError] = useState("")
  const devices=deviceCards(info,useRealtimeStore().center)
  const online = info && !info.offline
  return <div className="mesh-panel">
    <DevicePicker ask={ask}/>
    {devices.length>1&&<div className="mesh-grid" style={{gridTemplateColumns:"repeat("+devices.length+",minmax(0,1fr))"}}>{devices.map(({id,label,Icon,online:active}) => {
      return <div key={id} data-online={!!active}>
        <Icon/><strong>{label}</strong><span><i/>{active ? "在线" : "离线"}</span>
      </div>
    })}</div>}
    <TaskCenter entry={entry}/>
    {online ? <>
      <p>{info.roles.includes("phone")&&(info.verified?"手机已核验 · ":"手机未核验 · ")}规划器{info.planner ? "在线" : "离线"} · {info.version}</p>
      {info.roles.includes("hub") && info.environment && <p>开发板 {info.environment.soc_c ?? "—"} °C · 可用 {info.environment.free_mb ?? "—"} MiB{info.environment.c3 && " · 传感器在线"}</p>}
      {info.goal && <p>{info.goal} · {info.phase}
        {!!info.count && <progress aria-label="已核验文件" max={info.count} value={info.checked ?? 0}/>}</p>}
    </> : null}
    {window.desktopApp?.phoneOpen && <button className="island-link" onClick={() => {
      setError("")
      void window.desktopApp?.phoneOpen?.().catch(() => setError("网关未就绪，请稍后再试。若仍失败，请检查安装和本机 19446 端口。"))
    }}>连接手机与设备管理 <Smartphone/></button>}
    {online && window.desktopApp?.meshOpen && <button className="island-link" onClick={() => {
      setError("")
      void window.desktopApp?.meshOpen?.().catch(() => setError("控制台未能打开，请检查跨端服务。"))
    }}>打开跨端控制台 <ArrowUpRight/></button>}
    {error && <p role="alert">{error}</p>}
  </div>
}
