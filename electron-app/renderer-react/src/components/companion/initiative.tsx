import {knownSites} from "./devices"
import {useState} from "react"
import {ArrowRight,ChevronDown,Cpu,Monitor,Orbit,Server,Smartphone} from "lucide-react"
import type {Center} from "./task-center"
import "./initiative.css"

type Sample={fresh:boolean;stamp:number;metrics:Record<string,number>}
type Run={analysis?:string;uid:string;owner:string;stamp:number;mode:string;summary:string;cause:string;evidence:string[];feedback:string;delivered:number;
  jobs:{id:string;name:string;state:string;result:string}[]}
export type Goal={goal:string;preference:string;quietFrom:number;quietTo:number;interval:number;learn:boolean;
  samples:Record<string,Sample>;events:boolean;due:number;next:string;memory:{id:string;text:string}[];runs:Run[]}
const icons={phone:Smartphone,pc:Monitor,x3:Cpu,vps:Server}
const site:Record<string,string>={phone:"手机",pc:"电脑",x3:"开发板",vps:"服务器"}
const status:Record<string,string>={running:"执行中",notify:"主动提醒",quiet:"保持安静",waiting:"等待回执",checked:"已复核",handoff:"接力",later:"稍后复查",
  failed:"未完成",interrupted:"已中断",done:"已完成",confirm:"待确认",queued:"排队中",cancelled:"已取消",partial:"部分完成"}
const demo="比较各端可用空间。调用系统诊断核实磁盘容量，结合实际回执推荐文件存放位置。第一次请主动通知我，之后仅在出现明显变化时提醒。"
const stamp=(t:number)=>new Date(t*1000).toLocaleTimeString("zh-CN",{hour12:false})
export function Initiative({center,busy,send,compact}:{compact?:boolean;center:Center;busy:boolean;send:(m:Record<string,unknown>)=>void}){
  const data=center.initiative
  const [open,show]=useState(!!data&&!compact)
  const [goal,setGoal]=useState(demo)
  const [minutes,setMinutes]=useState(30)
  const [pref,preference]=useState("")
  const [learn,remember]=useState(false)
  const [night,quiet]=useState(true)
  const [chosen,choose]=useState("")
  const enabled=(id:string)=>center.plugins.some(p=>p.key===id&&p.enabled)
  const active=data?.runs[0]
  const can=enabled("proactive")&&enabled("fusion")
  const visible=knownSites(center)
  const nodes=(center.flow?.nodes??[]).filter(id=>visible.includes(id))
  const target=chosen||nodes[0]||""
  return <section className="initiative">
    <button className="ig-head" onClick={()=>show(!open)} aria-expanded={open}><Orbit/>
      <span>主动目标<small>{data?(active?status[active.mode]+" · "+active.cause:"正在采集各端状态"):"让栖络持续关注一件事"}</small></span><ChevronDown/></button>
    {open&&<div className="ig-content">
      <div className="ig-sites" style={{gridTemplateColumns:"repeat("+Math.max(1,visible.length)+",minmax(0,1fr))"}}>{(Object.keys(icons) as (keyof typeof icons)[]).filter(id=>visible.includes(id)).map(s=>{
        const Icon=icons[s],v=data?.samples[s]
        const m=v?.metrics
        return <div key={s} data-fresh={!!v?.fresh}><Icon/><strong>{site[s]}</strong>
          <b>{!enabled(s)?"未授权":!data?(nodes.includes(s)?"在线":"未连接"):!v?"待采样":!v.fresh?"已过期":
            m?.battery!==undefined?m.battery+"% 电量":m?.free_gb!==undefined?m.free_gb.toFixed(1)+" GiB":"已连接"}</b>
          {v&&<small>{stamp(v.stamp)}</small>}</div>
      })}</div>
      {!enabled("phone")&&<small>手机电量和空间需在手机「插件」中开启「手机电量与空间」。</small>}
      {!data?<>
        <label>希望栖络关注什么？<textarea maxLength={600} rows={4} value={goal} onChange={e=>setGoal(e.target.value)}/></label>
        <div className="ig-actions"><button onClick={()=>setGoal(demo)}>联合巡检</button>
          <button onClick={()=>setGoal("关注已授权的通知和文件变动，发现可能与项目有关的新要求时，先查随身资料并给出下一步建议。没有相关进展时保持安静。")}>跟进项目</button>
          <button onClick={()=>setGoal("对比各设备资源，核实可用空间，并提出一条保存巡检结论的随手记请求。等待我确认后再核对是否保存成功，勿重复提交。")}>巡检并记笔记</button></div>
        <label>我的偏好<input value={pref} maxLength={200} placeholder="例如，结论放在最前面" onChange={e=>preference(e.target.value)}/></label>
        <label>评估时机<select value={minutes} onChange={e=>setMinutes(Number(e.target.value))}>
          <option value={0}>启动、新事件或指定复查时</option>
          {[5,15,30,60,180].map(n=><option value={n} key={n}>新事件和每 {n} 分钟</option>)}</select></label>
        <label className="ig-check"><input type="checkbox" checked={night} onChange={e=>quiet(e.target.checked)}/>北京时间 23:00 至 08:00 暂缓通知</label>
        <label className="ig-check"><input type="checkbox" checked={learn} onChange={e=>remember(e.target.checked)}/>记住偏好和反馈统计，沿用 Mem0 同步授权</label>
        <small>每 30 秒更新设备指标。目标、指标和已授权情境会交给随身模型，可能产生 API 费用。写入需确认。可随时停止。</small>
        {!can&&<small>请在配对时开启跨端插件，并启用联合分析和主动助手。</small>}
        <button className="ig-go" disabled={busy||!can||!goal.trim()} onClick={()=>send({action:"start",goal,interval:minutes,preference:pref,learn,quietFrom:night?23:0,quietTo:night?8:0})}>开始关注 <ArrowRight/></button>
      </>:<>
        <strong>{data.goal}</strong>
        <small>{data.events?"使用授权情境":"未开启情境读取，仅看设备指标与授权任务"} · {data.due?"下次评估 "+stamp(data.due):"等待事件"} · {data.quietFrom===data.quietTo?"不设静默时段":"夜间暂缓通知"}</small>
        <div className="ig-actions"><select aria-label="接力节点" value={target} onChange={e=>choose(e.target.value)}>
          {nodes.map(s=><option key={s} value={s}>{site[s]}</option>)}</select>
          <button disabled={busy||!nodes.includes(target)} onClick={()=>send({action:"handoff",site:target})}>接着处理</button>
          <button disabled={busy} onClick={()=>send({action:"stop"})}>停止并清除</button></div>
        {data.runs.map(run=><div key={run.uid} className="ig-run">
          <strong>{site[run.owner]} · {status[run.mode]}</strong><time>{stamp(run.stamp)}</time>
          <small>{run.cause} · {run.evidence.join(" / ")||"等待有效数据"}</small>
          {run.summary&&<p>{run.summary}</p>}
          {run.mode==="notify"&&!run.delivered&&<small>提醒已暂缓</small>}
          {run.jobs.map(j=><details key={j.id}><summary>{j.name} · {status[j.state]}</summary><p>{j.result||"等待设备回执"}</p></details>)}
          {data.learn&&run.summary&&!["failed","interrupted"].includes(run.mode)&&<div className="ig-actions">{Object.entries({helpful:"有帮助",later:"稍后提醒",less:"少打扰"}).map(([vote,label])=>
            <button disabled={busy||!!run.feedback} aria-pressed={run.feedback===vote} key={vote} onClick={()=>send({action:"feedback",uid:run.uid,vote})}>{label}</button>)}</div>}
        </div>)}
        {data.learn&&<details><summary>偏好与反馈</summary>{data.memory.map(m=><p key={m.id}>{m.text}</p>)}<button onClick={()=>send({action:"reset"})}>重置统计</button></details>}
      </>}
    </div>}
  </section>
}
