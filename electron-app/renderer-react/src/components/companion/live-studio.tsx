import {knownSites} from "./devices"
import {useState,useEffect} from "react"
import {Activity,ArrowUp,Check,ChevronDown,Cpu,Monitor,Server,Smartphone,Radio,RefreshCw,Square,Network} from "lucide-react"
import {Initiative} from "./initiative"
import type {Center} from "./task-center"
import "./live-studio.css"

const supported=[["phone","手机",Smartphone],["pc","电脑",Monitor],["x3","开发板",Cpu],["vps","服务器",Server]] as const
const name=(id:string)=>supported.find(n=>n[0]===id)?.[1]??({library:"随身文件库",initiative:"主动目标",desktop:"电脑"} as Record<string,string>)[id]??id
const status:Record<string,string>={queued:"排队中",running:"执行中",done:"已完成",cancelled:"已取消",confirm:"等你确认",failed:"未完成",partial:"部分完成",interrupted:"已中断",quiet:"保持安静",waiting:"等待回执",checked:"已复查",later:"稍后复查",handoff:"已移交",notify:"提醒"}
const active=(s:string)=>["queued","running"].includes(s)
const time=(t?:number)=>t?new Date(t*1000).toLocaleTimeString("zh-CN",{hour12:false}):""
const bytes=(b:number)=>b<1024?b+" B":(b/1024).toFixed(1)+" KiB"
type Send=(op:string,fields:Record<string,unknown>)=>void
type Job=Center["jobs"][number]
function Receipt({j,send,locked}:{j:Job;send:Send;locked:boolean}){
 const [open,setOpen]=useState(false)
 const confirm=j.state==="confirm"
 const transfer=j.kind==="transfer", [from,to,file]=j.arg.split("|",3)
 return <div className="ls-job" data-state={j.state}>
   <button aria-expanded={open||confirm} onClick={()=>setOpen(!open)} disabled={confirm}>
     <span>{j.name}</span><small>{status[j.state]??j.state}</small>{!confirm&&<ChevronDown/>}
   </button>
   {transfer&&<div className="ls-route">{name(from)} → {name(to)} · {file}</div>}
   {j.transfer&&<div className="ls-route"><progress value={j.transfer.verified} max={j.transfer.size||1}/>已校验 {bytes(j.transfer.verified)} / {bytes(j.transfer.size)}</div>}
   {(open||confirm)&&<div className="ls-detail">
     {j.arg&&!transfer&&<p>{j.arg}</p>}
     {j.steps.map((s,i)=><p key={i}><b>{name(s.site)} · {confirm?"待批准":status[s.state]??s.state}</b> {time(s.stamp)} {s.text}</p>)}
     {j.result&&<p>{j.result}</p>}
     {confirm&&<div className="ls-buttons"><button disabled={locked} onClick={()=>send("cancel",{id:j.id})}>拒绝</button>
       {j.kind==="app"?<small>请在手机任务页核对</small>:<button disabled={locked} onClick={()=>send("approve",{id:j.id})}><Check/>确认执行</button>}</div>}
   </div>}
 </div>
}

export function LiveStudio({center,send,busy,offline}:{center:Center;send:Send;busy:boolean;offline:boolean}){
 const {jobs,flow,initiative}=center
 const [now,setNow]=useState(()=>Date.now()/1000)
 const [draft,setDraft]=useState("")
 const [chosen,setTarget]=useState("")
 const [selected,select]=useState("pc")
 const [pick,pickTurn]=useState("")
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()/1000),3000);return()=>clearInterval(timer)},[])
 const turns=flow?.turns??[]
 const turn=turns.find(t=>t.id===pick)??turns.at(-1)
 const locked=offline||busy
 const enabled=(key:string)=>center.plugins.some(p=>p.key===key&&p.enabled)
 const fusion=jobs.find(j=>j.kind==="fusion"||j.kind==="dispatch")
 const run=initiative?.runs[0]
 const pending=jobs.filter(j=>j.state==="confirm")
 const visible=knownSites(center)
 const nodes=supported.filter(([id])=>visible.includes(id))
 const live=(flow?.nodes??center.online).filter(id=>visible.includes(id))
 const target=chosen||live[0]||""
 const observe=nodes.map(([id,title,Icon])=>{
    const sample=initiative?.samples[id]
    const step=fusion?.steps.find(s=>s.site===id)
    const reading=sample&&sample.stamp>=(step?.stamp??0)?sample:step
    const online=!offline&&live.includes(id)
    const fresh=online&&enabled(id)&&!!reading?.stamp&&now-reading.stamp<=65&&now-reading.stamp>=-10
    const metrics=fresh?reading?.metrics:undefined
    return {id,title,Icon,online,metrics,stamp:reading?.stamp,free:metrics?.free_gb,
      label:offline?"已断开":!enabled(id)?"未授权":!online?"离线":step&&active(step.state)?"采集中":!fresh&&reading?.stamp?"已过期":metrics?"在线":"待采集"}
 })
 const focused=observe.find(o=>o.id===selected)??observe[0]
 if(!focused)return <p>正在等待设备接入…</p>
 const max=Math.max(.1,...observe.map(n=>n.free??0))
 const ready=observe.filter(n=>n.free!==undefined).sort((a,b)=>b.free!-a.free!)
 const working=jobs.some(j=>active(j.state))||turns.some(t=>active(t.phase))||run?.mode==="running"
 const submit=()=>{
    if(!draft.trim()||locked||!flow||!live.includes(target))return
    send("talk",{owner:target,text:draft.trim()});setDraft("");pickTurn("")
 }
 const related=turn?.tasks??[]
 const rest=jobs.filter(j=>j.state!=="confirm"&&!related.some(t=>t.id===j.id))
 return <section className="live-studio" aria-label="实时智能体工作台">
   <div className="ls-left"><div className="ls-top"><strong><Radio/>实时智能体</strong><small>{offline?"连接中断":working?"正在协作":live.length+" 端在线"}</small>
   <button aria-label="重新采集各设备信息" disabled={locked||!enabled("fusion")||!!fusion&&active(fusion.state)} onClick={()=>send("run",{kind:"fusion",arg:""})}><RefreshCw/>采集</button></div>
   <div className="ls-sky">
     <div className="ls-nodes" style={{gridTemplateColumns:"repeat("+observe.length+",minmax(0,1fr))"}}>{observe.map(({id,title,Icon,online,free,label})=>
       <button key={id} aria-pressed={focused.id===id} onClick={()=>select(id)} data-up={online}>
         <Icon/><span>{title}</span><b>{free==null?label:free.toFixed(1)}</b>
         <i><span style={{width:(free??0)*100/max+"%"}}/></i>
       </button>)}</div>
     <div className="ls-sample">{focused.title} · {focused.label} {time(focused.stamp)}
       {focused.metrics&&Object.entries(focused.metrics).map(([k,v])=>{
         const value:Record<string,string>={free_gb:v+" GiB 可用",mem_mb:v+" MiB 内存可用",temp:v+" °C",load:"负载 "+v,battery:"电量 "+v+"%",cpu:v+" 核",disk_pct:"剩余 "+v+"%"}
         return value[k]&&<span key={k}>{value[k]}</span>
       })}</div>
     <div className="ls-merge"><Network/><div><b>信息融合 · 可用空间 GiB</b>
       <p>{offline?"恢复连接后更新，历史回执仍可查阅。":ready.length>1?
         "已核实 "+ready.length+" 端，"+ready[0].title+"剩余空间最多。"+(ready.length<observe.length?"缺失设备未参与比较。":""):
         "点击采集以比较在线设备的可用空间（GiB）。"}</p>
       {visible.includes("phone")&&!enabled("phone")&&<small>在手机插件页开启「手机电量与空间」。</small>}
     </div></div>
   </div>
   {flow?<div className="ls-compose">
    <textarea aria-label="给智能体下达任务" rows={2} maxLength={1200} placeholder="请检查各设备空间，推荐文件存放位置…" value={draft} onChange={e=>setDraft(e.target.value)}
      onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit()}}}/>
    <div><select aria-label="执行节点" value={target} onChange={e=>setTarget(e.target.value)}>{nodes.map(([id,title])=><option key={id} value={id} disabled={!live.includes(id)}>{title} · Pi</option>)}</select>
     <button onClick={()=>setDraft("请联合分析各设备实时可用空间，说明数据来源，推荐一台适合存放文件的设备。")}>联合巡检</button>
     <button aria-label="发送任务" disabled={locked||!draft.trim()||!live.includes(target)} onClick={submit}><ArrowUp/></button></div>
   </div>:<p>在随身配对中开启对话与共享记忆后，可跨端接续任务。</p>}
   </div><div className="ls-right">
   {pending.map(j=><Receipt key={j.id} j={j} send={send} locked={locked}/>)}
   {run&&<details className="ls-auto" open={run.mode==="running"}><summary>主动目标 · {name(run.owner)} · {status[run.mode]}</summary>
    <p>{initiative?.goal}</p><small>{run.cause} · {run.evidence.join(" / ")}</small><p>{run.analysis}</p><p>{run.summary}</p>
    {initiative?.memory.map(m=><small key={m.id}>{m.text}</small>)}</details>}
   <div className="ls-top"><strong><Activity/>执行动态</strong>
    {turns.length>0&&<select aria-label="查看任务轮次" value={pick} onChange={e=>pickTurn(e.target.value)}><option value="">跟随最新</option>
     {turns.slice().reverse().map(t=><option key={t.id} value={t.id}>{time(t.stamp)} {t.question.slice(0,14)}</option>)}</select>}
   </div>
   {turn&&<div className="ls-flow">
    <div><small>{time(turn.stamp)}　{name(turn.source)}发起</small><p>{turn.question}</p></div>
    <div><small>{name(turn.owner)} · Pi　{related.some(j=>j.state==="confirm")?"等待确认":status[turn.phase]}</small>
      {active(turn.phase)&&<button disabled={locked} onClick={()=>send("halt",{id:turn.id})}><Square/>停止</button>}
      {turn.helpers?.map((h,i)=><p key={i}>委派至{name(h.site)} · {status[h.phase]??h.phase}</p>)}
      {related.filter(j=>j.state!=="confirm").map(t=>{const j=jobs.find(item=>item.id===t.id);return j?<Receipt key={j.id} j={j} send={send} locked={locked}/>:<p key={t.id}>{t.name} · {status[t.state]}</p>})}
    </div>
    {turn.answer&&<div><small>{active(turn.phase)?"正在回应":"智能体回复"}</small><p>{turn.answer}</p></div>}
   </div>}
   {!turn&&!jobs.length&&<p className="ls-hint">发出第一条任务后，这里会显示委派、工具调用和设备回执。</p>}
   {flow&&<Initiative compact center={center} busy={locked} send={fields=>send("initiative",fields)}/> }
   {rest.length>0&&<div className="ls-other"><small>其他设备任务</small>{rest.map(j=><Receipt key={j.id} j={j} send={send} locked={locked}/>)}</div>}
 </div></section>
}
