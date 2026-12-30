import {knownSites} from "./devices"
import { useCallback, useEffect, useRef, useState } from "react"
import { Check, ChevronRight, CirclePlay, Clock3, Cpu, Layers3, LoaderCircle, LockKeyhole, Search, Smartphone } from "lucide-react"
import { native, phoneSend, useRealtimeStore } from "@/lib/realtime-store"
import "./task-center.css"
import {LiveStudio} from "./live-studio"
import {SharedThread,type Flow} from "./shared-thread"
import {ServiceAccess,serviceTitle,type ServiceGrant} from "./service-access"
import {LifePanel} from "./life-panel"
import {Initiative,type Goal} from "./initiative"
import {Workbench} from "./workbench"

type Plugin={key:string;name:string;sites:string;hint:string;enabled:boolean;locked:boolean;confirm:boolean}
type Step={stamp?:number;metrics?:Record<string,number>;site:string;state:string;text:string;attempt:number}
type Job={transfer?:{verified:number;size:number};delegate?:string;canClean?:boolean;name:string;id:string;kind:string;state:string;steps:Step[];arg:string;origin:string;result:string;created:number}
type Tool={name:string;description:string;active:boolean}
export type Center={terminals?:string[];initiative?:Goal|null;flow?:Flow|null;permissions?:ServiceGrant[];watches?:string[];nextWeekly?:number;edge?:boolean;plugins:Plugin[];jobs:Job[];online:string[]}
export type Reply={routes?:Record<string,string>;page?:Flow;project?:string;device?:string;devices?:string[];kernel?:Center;tools?:Tool[];error?:string}
const states:Record<string,string>={confirm:"待确认",queued:"等待终端",running:"执行中",done:"已完成",partial:"部分完成",failed:"失败",cancelled:"已取消"}
const sites:Record<string,string>={vps:"服务器",pc:"电脑",phone:"手机",x3:"开发板",desktop:"电脑",agent:"智能体",routine:"自动交付"}
const badges:Record<string,string>={health:"多端体检",inbox:"收件箱",focus:"专注计时",briefing:"今日简报"}
const names:Record<string,string>={read:"读取文件",write:"写入文件",ls:"浏览目录",find:"查找文件",grep:"搜索内容",edit:"编辑文件",bash:"命令行",powershell:"PowerShell",terminal_task:"随身任务中心",mesh_agent:"跨端协调",screen_action:"屏幕操作",screen_snapshot:"屏幕截图",screen_state:"窗口状态",desktop_tools:"桌面操作",environment_memory:"环境记忆",delegate_task:"委派任务",cancel_task:"取消委派",retry_task:"重试委派",cleanup_task_history:"清理委派历史",show_assistant_expression:"伙伴表情",set_tts_voice:"语音音色",set_assistant_standby:"待机控制",netease_music:"网易云音乐",youtube_media:"视频播放"}

export function TaskCenter({phone,page,onTasks,entry}:{entry?:{tab:string;shared?:boolean};phone?:Center;page?:"实时"|"任务"|"插件"|"工作台";onTasks?:()=>void}){
  const [tab,setTab]=useState(entry?.tab??"任务")
  useEffect(()=>{if(entry){setTab(entry.tab);setQuery("");setError("")}},[entry])
  useEffect(()=>{
    const visit=(e:Event)=>setTab((e as CustomEvent<string>).detail)
    window.addEventListener("jarvis-visit",visit)
    return ()=>window.removeEventListener("jarvis-visit",visit)
  },[])
  const view=page??tab
  const desktop=!page
  const [data,setData]=useState<Reply>()
  const [tools,setTools]=useState<Tool[]>([])
  const [query,setQuery]=useState("")
  const [kind,setKind]=useState("weekly")
  const [copied,setCopied]=useState("")
  const [arg,setArg]=useState("")
  const [device,setDevice]=useState("")
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState("")
  const generation=useRef(0)
  const lock=useRef(false)
  const {sessionId:session,phone:phoneState}=useRealtimeStore()
  const phoneConnected=phoneState?.cloud===true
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
      else setData(old=>JSON.stringify(old)===JSON.stringify(r)?old:r)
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
    const t=window.setInterval(()=>{if(!document.hidden&&(view==="任务"||view==="实时")&&!lock.current)load()},data?.device&&window.desktopApp?.followKernel?30000:5500)
    return ()=>{window.clearInterval(t);generation.current++;lock.current=false}
  },[desktop,device,session,view,data?.device])
  const [disconnected,setDisconnected]=useState(false)
  const [live,setLive]=useState<{device:string;kernel:Center}>()
  useEffect(()=>{
    setLive(undefined)
    setDisconnected(false)
    if(!desktop||!data?.device||(view!=="任务"&&view!=="实时")||!window.desktopApp?.followKernel)return
    const selected=data.device
    return window.desktopApp.followKernel(selected,kernel=>{
      setDisconnected(!kernel)
      if(kernel)setLive({device:selected,kernel})
    })
  },[desktop,data?.device,view])
  const center=desktop?(live&&live.device===data?.device?live.kernel:data?.kernel):phone
  const visible=knownSites(center)
  const storage=visible.filter(id=>["pc","x3","vps"].includes(id))
  const hosts=storage.filter(id=>id!=="pc")
  const routes=center?.plugins.some(p=>p.key==="library"&&p.enabled)?["library",...storage]:storage
  const plugins=(center?.plugins??[]).flatMap(p=>{
    const targets=p.sites.split(" ").filter(id=>visible.includes(id))
    if(!targets.length||(!visible.includes("x3")&&["autoweek","handoff"].includes(p.key)))return []
    if(["service","diagnose","rollback","release"].includes(p.key)&&!hosts.length)return []
    if(p.key==="transfer"&&routes.length<2)return []
    return [{...p,sites:targets.join(" ")}]
  })
  const options=plugins.filter(p=>p.enabled)
  const selected=options.find(p=>p.key===kind)??options[0]
  const [host,setTarget]=useState("")
  const target=host||hosts[0]||""
  const [metric,setMetric]=useState("overview")
  const [from,setSource]=useState("")
  const source=from||routes[0]||""
  const [to,setDest]=useState("")
  const dest=to||routes.find(id=>id!==source)||""
  const [verb,setVerb]=useState("start")
  const [service,setService]=useState("metrics")
  const grants=center?.permissions?.filter(item=>item.site===target)??[]
  const authorized=grants.filter(g=>g.level>0)
  const currentGrant=authorized.find(g=>g.alias===service)
  const alias=service==="monitor"?"monitor":currentGrant?.alias??""
  const [store,setStoreSite]=useState("")
  const storeSite=store||storage[0]||""
  const [fileAction,setFileAction]=useState("scan")
  const linux=selected?.key==="diagnose"||selected?.key==="service"||selected?.key==="rollback"||selected?.key==="release"
  const stale=(linux&&!hosts.includes(target))||(selected?.key==="workdir"&&!storage.includes(storeSite))||
    (selected?.key==="transfer"&&(!routes.includes(source)||!routes.includes(dest)))
  const input=stale?"":selected?.key==="diagnose"?target+"|"+metric:selected?.key==="rollback"?target:
    selected?.key==="workdir"?(["read","find"].includes(fileAction)&&!arg.trim()?"":storeSite+"|"+fileAction+(["read","find"].includes(fileAction)?"|"+arg.trim():"")):
    selected?.key==="service"?(alias&&(!["watch","unwatch"].includes(verb)||currentGrant?.level===2)?target+"|"+verb+"|"+alias:""):
    selected?.key==="release"&&arg.trim()?target+"|"+arg.trim():
    selected?.key==="transfer"&&arg.trim()&&source!==dest?source+"|"+dest+"|"+arg.trim():selected?.key==="transfer"?"":arg.trim()
  const pending=center?.jobs.filter(j=>j.state==="confirm").length??0
  const matches=(s:string)=>s.toLowerCase().includes(query.toLowerCase().trim())
  return <section className="task-center">
    {desktop&&<div className="tc-tabs">{["实时","任务","工作台","插件","本机"].map(t=><button key={t} aria-pressed={view===t}
      onClick={()=>{setTab(t);setQuery("");setError("")}}>{t}{t==="任务"&&pending?" · "+pending:""}</button>)}</div>}
    {view!=="本机"&&desktop&&!!data?.devices?.length&&<select aria-label="配对设备" value={data.device}
      onChange={e=>{setDevice(e.target.value);setData(undefined);setArg("")}}>
      {data.devices.map(d=><option key={d}>{d}</option>)}</select>}
    {error&&<div role="alert">{error}</div>}
    {!center&&desktop&&view==="实时"&&!busy&&!error&&<section className="ls-welcome"><Layers3/><strong>连接你的第一台设备</strong>
      <p>电脑可独立使用。手机可通过同一 Wi-Fi 扫码直连。需要共享任务时，再配置随身服务。</p>
      <button onClick={()=>void window.desktopApp?.phoneOpen?.().catch(()=>setError("设备中心未启动，请检查本机网关"))}><Smartphone/>连接手机</button>
    </section>}
    {!center&&!(desktop&&view==="实时"&&!busy)&&view!=="本机"&&view!=="工作台"&&!error&&<div className="tc-note">{busy?"正在连接随身服务…":desktop?"在设备中心配对手机并开启随身模式，即可共享任务。":"请检查随身服务连接和版本。"}</div>}
    {view==="实时"&&center&&<LiveStudio key={"LiveStudio-"+(data?.device??"phone")} center={center} offline={desktop?disconnected:!phoneConnected} busy={busy} send={(op,m)=>void dispatch(op,m)}/>}
    {view==="工作台"&&<LifePanel key={"LifePanel-"+(data?.device??"local")} device={data?.device} paired={!!center} board={visible.includes("x3")}/>}
    {center&&view==="工作台"&&<Workbench key={"Workbench-"+(data?.device??"phone")} device={data?.device} project={data?.project}
      canCode={options.some(p=>p.key==="code")} canRead={options.some(p=>p.key==="library")}
      onTask={()=>{setTab("任务");onTasks?.()}}/>}
    {center&&view==="任务"&&<>
      {!center.flow&&entry?.shared&&<p className="tc-note">请在配对时开启随身模式、对话与共享记忆。</p>}
      {center.flow&&<Initiative key={"goal-"+(data?.device??"phone")} center={center} busy={busy||disconnected}
        send={fields=>void dispatch("initiative",fields)}/>}
      {center.flow&&<SharedThread key={"SharedThread-"+(data?.device??"phone")} flow={center.flow} initialOpen={entry?.shared} offline={disconnected} busy={busy}
        send={(op,fields)=>void dispatch(op,fields)} openJob={id=>{
          const job=document.getElementById("paired-job-"+id)
          if(job){job.scrollIntoView({behavior:"smooth",block:"center"});job.focus({preventScroll:true})}
          else setError("较早的任务请在操作记录中查看")
        }}/>}
      <div className="tc-line"><Layers3/><strong>跨端任务</strong><span>{center.online.map(s=>sites[s]).join(" · ")} 在线</span></div>
      {options.some(p=>["fusion","dispatch","diagnose","transfer","service","workdir","audit"].includes(p.key))&&<>
        <div className="tc-shortcuts">{[["fusion","联合分析"],["dispatch","送报告到电脑"],["diagnose","系统诊断"],["transfer","跨端传送"],["service","服务与权限"],["workdir","文件与清理"],["audit","操作记录"]].map(([key,title])=>options.some(p=>p.key===key)&&<button key={key} aria-pressed={selected?.key===key} onClick={()=>{setKind(key);setArg("")}}>{title}</button>)}</div>
        {center.watches?.map(v=>{
          const [site,,alias]=v.split("|")
          return <div className="tc-note" key={v}>{sites[site]} · {alias==="monitor"?"资源监测":alias+" 自动恢复"} 已开启
            <button disabled={busy} onClick={()=>dispatch("run",{kind:"service",arg:site+(alias==="monitor"?"|stop|":"|unwatch|")+alias})}>申请关闭</button></div>
        })}
      </>}
      {options.some(p=>p.key==="weekly")&&<>
        <div className="tc-note">{center.edge?"开发板已连接 · 电脑离线也能记录":"可提交任务，等待开发板处理"}</div>
        <div className="tc-shortcuts">{[["progresslog","记进展"],["expense","记支出"],["weekly","周报"],["ledger","账本"],["lookup","检索"],["handoff","送到电脑"]].map(([key,title])=>options.some(p=>p.key===key)&&<button key={key} aria-pressed={selected?.key===key} onClick={()=>{setKind(key);setArg("")}}>{title}</button>)}</div>
      </>}
      {!!center.nextWeekly&&<div className="tc-note">下次周报 · 北京时间 {new Date(center.nextWeekly*1000).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}
        <button disabled={busy} onClick={()=>dispatch("toggle",{kind:"autoweek",enabled:false})}>关闭自动交付</button></div>}
      {selected&&<div className="tc-box">
        <div className="tc-run"><select aria-label="选择任务" value={selected.key} onChange={e=>{setKind(e.target.value);setArg("")}}>
          {options.filter(p=>p.key!=="cleanup").map(p=><option key={p.key} value={p.key}>{badges[p.key]??p.name}</option>)}</select>
        <button disabled={busy||!!selected.hint&&!input} onClick={()=>{void dispatch("run",{kind:selected.key,arg:selected.hint?input:""});setArg("")}}><CirclePlay/>{selected.confirm?"创建":"运行"}</button></div>
        {linux&&<div className="tc-run">
          <select aria-label="目标设备" value={target} onChange={e=>{setTarget(e.target.value);setVerb("start");setMetric("overview");if(service==="accelerator")setService("metrics")}}>{hosts.map(id=><option key={id} value={id}>{sites[id]}</option>)}</select>
          {selected.key==="diagnose"&&<select aria-label="诊断项目" value={metric} onChange={e=>setMetric(e.target.value)}>
            {Object.entries({overview:"资源概览",disk:"磁盘空间",network:"网络接口",process:"进程占用",services:"服务状态",logs:"运行日志",files:"交换区文件",releases:"已发布版本",...target==="x3"?{bpu:"BPU 占用",ros:"ROS 2 自检"}:{}}).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select>}
          {selected.key==="service"&&<select aria-label="服务操作" value={verb} disabled={!alias} onChange={e=>setVerb(e.target.value)}>{Object.entries({start:"启动",stop:"停止",restart:"重启",...currentGrant?.level!==2?{}:{watch:"开启故障巡检",unwatch:"关闭故障巡检"}}).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select>}
        </div>}
        {selected.key==="service"&&<div className="tc-run">
          <select aria-label="选择服务" value={alias} onChange={e=>{setService(e.target.value);setArg("");setVerb("start")}}>
            {!alias&&<option disabled value="">请先在下方授权服务</option>}
            {authorized.map(g=><option value={g.alias} key={g.alias}>{serviceTitle(g.alias)}</option>)}
            <option value="monitor">每分钟资源巡检</option>
          </select>
          <button disabled={busy||!options.some(p=>p.key==="diagnose")} onClick={()=>dispatch("run",{kind:"diagnose",arg:target+"|services"})}>查状态</button>
        </div>}
        {selected.key==="service"&&<ServiceAccess key={(data?.device??"phone")+target} grants={grants} site={target} busy={busy} desktop={desktop}
          canRefresh={options.some(p=>p.key==="diagnose")} refresh={()=>void dispatch("run",{kind:"diagnose",arg:target+"|services"})}
          save={fields=>{setVerb("start");setService(String(fields.alias));void dispatch("permission",fields)}}/>}
        {selected.key==="workdir"&&<div className="tc-run">
          <select aria-label="存储设备" value={storeSite} onChange={e=>setStoreSite(e.target.value)}>{storage.map(key=><option key={key} value={key}>{sites[key]}</option>)}</select>
          <select aria-label="文件操作" value={fileAction} onChange={e=>{setFileAction(e.target.value);setArg("")}}>
            <option value="scan">清理预览</option><option value="list">按大小排列</option><option value="find">查找文件</option><option value="read">阅读文本</option>
          </select>
        </div>}
        {selected.key==="transfer"&&<div className="tc-run">{[source,dest].map((value,i)=><select aria-label={i?"接收端":"发送端"} value={value} key={i} onChange={e=>(i?setDest:setSource)(e.target.value)}>
          {Object.entries({library:"随身文件库",pc:"电脑",x3:"开发板",vps:"服务器"}).filter(([id])=>routes.includes(id)).map(([id,label])=><option key={id} value={id}>{i?"到":"从"}{label}</option>)}
        </select>)}</div>}
        {selected.hint&&selected.key!=="service"&&(selected.key!=="workdir"||["read","find"].includes(fileAction))&&!["diagnose","rollback"].includes(selected.key)&&<input maxLength={150} value={arg} aria-label={selected.name} placeholder={({workdir:fileAction==="find"?"文件名关键词":"文本文件名（含扩展名）",transfer:"文件名（含扩展名）",service:"请输入已授权的服务别名",release:"已验证的编程任务编号",inference:"开发板 交换区图片名"} as Record<string,string>)[selected.key]??selected.hint} onChange={e=>setArg(e.target.value)}/>}
        <div className="tc-note">{selected.key==="workdir"?"仅访问本配对交换区。预览不会删除文件，只统计超过 24 小时的传输临时文件。":selected.key==="service"?(!alias?"刷新列表，展开服务并设置权限，随后可在此创建操作。":service==="metrics"?"系统每 5 秒采样。异常退出或卡死会自动重启。手动停止后保持停止，直到再次启动或设备重启。":service==="accelerator"?"仅控制栖络的推理入口。停止后暂停图片分类和 ROS 自检。":service==="monitor"?"每分钟检查一次资源，异常时通知。":"仅可操作管理员授权的服务。可先查状态获取别名。"):selected.key==="transfer"?"单文件最多 8 MiB。电脑交换区在文档下的 Qilo Exchange 配对目录。":selected.key==="dispatch"?"各端并行采样，离线项单独标明。报告将保存到电脑文档下的 Qilo Exchange。":selected.key==="inference"?"先将不超过 2 MiB 的 JPG 或 PNG 送到 开发板。推理仅在 BPU 空闲时运行。":selected.key==="release"||selected.key==="rollback"?"切换已验证的代码快照，不自动运行。":selected.key==="health"?"自动汇总已启用的终端，离线项将单独标记":selected.key==="autoweek"?"确认后替换原计划，每周自动写入电脑收件箱，可随时关闭":selected.key==="handoff"?"确认后由 开发板 生成周报，电脑上线后收件，最多等待 24 小时":selected.key==="code"?"确认后会将所选源码发送至桌面模型，改动只进独立分支":selected.key==="weekly"?"汇总最近 7 天的进展、阻碍、计划、资料和开销":selected.confirm?"请核对任务卡，确认后执行":"在 "+selected.sites.split(" ").map(s=>sites[s]).join("、")+" 执行"}</div>
      </div>}
      {!center.jobs.length&&<div className="tc-empty"><Clock3/>还没有任务</div>}
      {center.jobs.map(j=><article key={j.id} tabIndex={-1} id={"paired-job-"+j.id} data-state={j.state}>
        <div className="tc-line">{j.state==="done"?<Check/>:j.state==="running"?<LoaderCircle className="tc-spin"/>:<Clock3/>}<strong>{j.name}</strong><span>{states[j.state]}</span></div>
        <div className="tc-note">{sites[j.origin]} · {new Date(j.created*1000).toLocaleString("zh-CN",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}{j.arg?" · "+j.arg:""}</div>
        {j.steps.length>1?j.steps.map((s,i)=><div className="tc-step" key={s.site+i}><b>{j.kind==="dispatch"&&i===j.steps.length-1?"交付":sites[s.site]}</b>{s.text||states[s.state]}</div>):j.result&&<div className="tc-result">{j.result}</div>}
        {j.steps.length>1&&j.result&&["fusion","dispatch"].includes(j.kind)&&<div className="tc-result">{j.result.split("\n")[0]}</div>}
        {j.canClean&&options.some(p=>p.key==="cleanup")&&<button disabled={busy} onClick={()=>dispatch("run",{kind:"cleanup",arg:j.steps[0].site+"|"+j.id})}>核对清理范围</button>}
        {j.kind==="code"&&j.state==="done"&&options.some(p=>p.key==="release")&&<button onClick={()=>{setArg(j.id);setKind("release")}}>选择此分支发布</button>}
        {j.state==="confirm"&&j.kind==="service"&&j.arg.includes("|watch|")&&<div className="tc-note">确认后将持续巡检。连续两次失败才尝试恢复，成功后间隔至少 10 分钟。主动停止不会触发恢复。</div>}
        {j.steps[0]?.state==="done"&&["weekly","handoff","lookup","ledger","fusion","dispatch","diagnose","audit"].includes(j.kind)&&<button onClick={async()=>{
          try{
            const text=["fusion","dispatch"].includes(j.kind)?j.result:j.steps[0].text
            if(desktop)await navigator.clipboard.writeText(text)
            else native("copyResult",text)
            setCopied(j.id);window.setTimeout(()=>setCopied(""),1800)
          }catch{setError("请长按结果选择文字")}
        }}>{copied===j.id?"已复制":"复制结果"}</button>}
        {j.state==="confirm"&&j.kind==="app"&&(desktop?<div className="tc-note">请在已配对手机的任务页核对</div>:<button disabled={busy} onClick={()=>native("reviewApp",JSON.stringify({id:j.id,arg:j.arg}))}>核对应用和步骤</button>)}
        {j.state==="confirm"&&j.kind!=="app"&&<button disabled={busy} onClick={()=>dispatch("approve",{id:j.id})}>确认执行</button>}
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
        const fixed=desktop&&["phone","app"].includes(p.key)
        return <div className="tc-row" key={p.key}><div>{p.name}
          <div className="tc-note">{p.locked?(p.key==="autoweek"?"需要共享记忆和周报交付权限":"配对时未授权"):fixed?"请在手机上切换":p.key==="phone"?"共享电量和可用存储":p.sites.split(" ").map(v=>sites[v]).join(" · ")+(p.confirm?" · 需确认":"")}</div></div>
          {p.locked?<LockKeyhole/>:fixed?<Smartphone/>:<button role="switch" aria-label={p.name} aria-checked={p.enabled} disabled={busy}
            onClick={()=>dispatch("toggle",{kind:p.key,enabled:!p.enabled})}/>}</div>})}
    </>}
  </section>
}
