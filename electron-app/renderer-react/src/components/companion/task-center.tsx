import { useCallback, useEffect, useRef, useState } from "react"
import { Check, ChevronRight, CirclePlay, Clock3, Cpu, Layers3, LoaderCircle, LockKeyhole, Search, Smartphone } from "lucide-react"
import { phoneSend, useRealtimeStore } from "@/lib/realtime-store"
import "./task-center.css"

type Plugin={key:string;name:string;sites:string;hint:string;enabled:boolean;locked:boolean;confirm:boolean}
type Step={site:string;state:string;text:string;attempt:number}
type Job={name:string;id:string;kind:string;state:string;steps:Step[];arg:string;origin:string;result:string;created:number}
type Tool={name:string;description:string;active:boolean}
export type Center={plugins:Plugin[];jobs:Job[];online:string[]}
export type Reply={device?:string;devices?:string[];kernel?:Center;tools?:Tool[];error?:string}
const states:Record<string,string>={confirm:"待确认",queued:"等待终端",running:"执行中",done:"已完成",partial:"部分完成",failed:"失败",cancelled:"已取消"}
const sites:Record<string,string>={vps:"VPS",pc:"电脑",phone:"手机",x3:"X3",desktop:"电脑",agent:"智能体"}
const badges:Record<string,string>={health:"多端体检",inbox:"收件箱",focus:"专注计时",briefing:"今日简报"}
const names:Record<string,string>={read:"读取文件",write:"写入文件",ls:"浏览目录",find:"查找文件",grep:"搜索内容",edit:"编辑文件",bash:"命令行",powershell:"PowerShell",terminal_task:"随身任务中心",mesh_agent:"跨端协调",screen_action:"屏幕操作",screen_snapshot:"屏幕截图",screen_state:"窗口状态",desktop_tools:"桌面操作",environment_memory:"环境记忆",delegate_task:"委派任务",cancel_task:"取消委派",retry_task:"重试委派",cleanup_task_history:"清理委派历史",show_assistant_expression:"伙伴表情",set_tts_voice:"语音音色",set_assistant_standby:"待机控制",netease_music:"网易云音乐",youtube_media:"视频播放"}

export function TaskCenter({phone,page}:{phone?:Center;page?:"任务"|"插件"}){
  const [tab,setTab]=useState("任务")
  const view=page??tab
  const desktop=!page
  const [data,setData]=useState<Reply>()
  const [tools,setTools]=useState<Tool[]>([])
  const [query,setQuery]=useState("")
  const [kind,setKind]=useState("health")
  const [arg,setArg]=useState("")
  const [device,setDevice]=useState("")
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState("")
  const generation=useRef(0)
  const lock=useRef(false)
  const session=useRealtimeStore().sessionId
  const dispatch=useCallback(async (op:string, fields:Record<string,unknown>={})=>{
    if(!desktop){
      if(lock.current)return
      lock.current=true;setBusy(true)
      phoneSend("kernel",{op,nonce:crypto.randomUUID(),...fields})
      window.setTimeout(()=>{lock.current=false;setBusy(false)},640)
      return
    }
    const background=op==="list"&&!!data?.kernel
    if(lock.current&&background)return
    const seq=++generation.current
    lock.current=true
    if(!background)setBusy(true)
    try{
      const r=await window.desktopApp?.kernel?.({op,nonce:crypto.randomUUID(),device:device||data?.device,...fields})
      if(seq!==generation.current)return
      if(!r||r.error){setError(r?.error??"连接暂不可用，请检查随身服务");return}
      if(op==="tools")setTools(r.tools??[])
      else setData(r)
      setError("")
    }catch{if(seq===generation.current)setError("请检查桌面语音服务与网关")}
    finally{if(seq===generation.current){lock.current=false;setBusy(false)}}
  },[desktop,device,data?.device,!!data?.kernel])
  const refresh=useRef(dispatch)
  useEffect(()=>{refresh.current=dispatch},[dispatch])
  useEffect(()=>{
    if(!desktop)return
    const load=()=>void refresh.current(view==="本机"?"tools":"list")
    load()
    const t=window.setInterval(()=>{if(!document.hidden&&view!=="本机"&&!lock.current)load()},5500)
    return ()=>{window.clearInterval(t);generation.current++;lock.current=false}
  },[desktop,device,session,view])
  const center=desktop?data?.kernel:phone
  const plugins=center?.plugins??[]
  const options=plugins.filter(p=>p.enabled)
  const selected=options.find(p=>p.key===kind)??options[0]
  const pending=center?.jobs.filter(j=>j.state==="confirm").length??0
  const matches=(s:string)=>s.toLowerCase().includes(query.toLowerCase().trim())
  return <section className="task-center">
    {desktop&&<div className="tc-tabs">{["任务","插件","本机"].map(t=><button key={t} aria-pressed={view===t}
      onClick={()=>{setTab(t);setQuery("");setError("")}}>{t}{t==="任务"&&pending?" · "+pending:""}</button>)}</div>}
    {view!=="本机"&&desktop&&!!data?.devices?.length&&<select aria-label="配对设备" value={data.device}
      onChange={e=>{setDevice(e.target.value);setData(undefined);setArg("")}}>
      {data.devices.map(d=><option key={d}>{d}</option>)}</select>}
    {error&&<div role="alert">{error}</div>}
    {!center&&view!=="本机"&&!error&&<div className="tc-note">{busy?"正在连接随身服务…":desktop?"在设备中心配对手机并开启随身模式，即可共享任务。":"请检查 VPS 连接和服务版本。"}</div>}
    {center&&view==="任务"&&<>
      <div className="tc-line"><Layers3/><strong>跨端任务</strong><span>{center.online.map(s=>sites[s]).join(" · ")} 在线</span></div>
      {selected&&<div className="tc-box">
        <div className="tc-run"><select aria-label="选择任务" value={selected.key} onChange={e=>{setKind(e.target.value);setArg("")}}>
          {options.map(p=><option key={p.key} value={p.key}>{badges[p.key]??p.name}</option>)}</select>
        <button disabled={busy||!!selected.hint&&!arg.trim()} onClick={()=>{void dispatch("run",{kind:selected.key,arg:selected.hint?arg.trim():""});setArg("")}}><CirclePlay/>{selected.confirm?"创建":"运行"}</button></div>
        {selected.hint&&<input maxLength={180} value={arg} aria-label={selected.hint} placeholder={selected.hint} onChange={e=>setArg(e.target.value)}/>}
        <div className="tc-note">{selected.key==="health"?"自动汇总已启用的终端，离线项将单独标记":selected.confirm?"确认后才会写入":"在 "+selected.sites.split(" ").map(s=>sites[s]).join("、")+" 执行"}</div>
      </div>}
      {!center.jobs.length&&<div className="tc-empty"><Clock3/>还没有任务，试试多端体检</div>}
      {center.jobs.map(j=><article key={j.id} data-state={j.state}>
        <div className="tc-line">{j.state==="done"?<Check/>:j.state==="running"?<LoaderCircle className="tc-spin"/>:<Clock3/>}<strong>{j.name}</strong><span>{states[j.state]}</span></div>
        <div className="tc-note">{sites[j.origin]} · {new Date(j.created*1000).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}{j.arg?" · "+j.arg:""}</div>
        {j.steps.length>1?j.steps.map(s=><div className="tc-step" key={s.site}><b>{sites[s.site]}</b>{s.text||states[s.state]}</div>):j.result&&<div className="tc-result">{j.result}</div>}
        {j.state==="confirm"&&<button disabled={busy} onClick={()=>dispatch("approve",{id:j.id})}>确认执行</button>}
        {["confirm","queued","running"].includes(j.state)&&<button disabled={busy} onClick={()=>dispatch("cancel",{id:j.id})}>取消</button>}
        {["failed","partial","cancelled"].includes(j.state)&&<button disabled={busy} onClick={()=>dispatch("retry",{id:j.id})}>重新运行</button>}
      </article>)}
    </>}
    {(view==="插件"&&center||view==="本机")&&<>
      <div className="tc-line"><Cpu/><strong>{view==="本机"?"Pi 会话工具":"插件管理"}</strong><span>{view==="本机"?tools.filter(t=>t.active).length+" / "+tools.length:options.length+" / "+plugins.length} 已启用</span></div>
      <div className="tc-note">{view==="本机"?"仅影响当前会话的工具列表，不构成系统权限隔离。":"按配对设备生效。关闭插件会取消使用它的未完成任务。"}</div>
      <label className="tc-search"><Search/><input placeholder="搜索名称、终端或工具" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      {view==="本机"?tools.filter(t=>matches(t.name+(names[t.name]??""))).map(t=><div className="tc-row" key={t.name}>
        <details><summary>{names[t.name]??t.name}<ChevronRight/></summary><div className="tc-note">{t.description}</div></details>
        <button role="switch" aria-label={names[t.name]??t.name} aria-checked={t.active} disabled={busy}
          onClick={()=>dispatch("tools",{switchTool:t.name,enabled:!t.active})}/></div>):
      plugins.filter(p=>matches(p.name+p.key+p.sites.split(" ").map(v=>sites[v]).join(""))).map(p=>{
        const fixed=desktop&&p.key==="phone"
        return <div className="tc-row" key={p.key}><div>{p.name}
          <div className="tc-note">{p.locked?"配对时未授权":fixed?"请在手机上切换":p.key==="phone"?"共享电量和可用存储":p.sites.split(" ").map(v=>sites[v]).join(" · ")+(p.confirm?" · 需确认":"")}</div></div>
          {p.locked?<LockKeyhole/>:fixed?<Smartphone/>:<button role="switch" aria-label={p.name} aria-checked={p.enabled} disabled={busy}
            onClick={()=>dispatch("toggle",{kind:p.key,enabled:!p.enabled})}/>}</div>})}
    </>}
  </section>
}
