import { useEffect, useState } from "react"
import { Cpu, MemoryStick, History, ListChecks, PanelsTopLeft, Blocks, Wrench, AudioLines, ChevronRight, Monitor, Smartphone, Server, CircuitBoard } from "lucide-react"
import type { MeshInfo } from "@/lib/realtime-store"

const links=[
  ["实时","实时智能体",CircuitBoard],["任务","任务进度",ListChecks],["工作台","资料与提醒",PanelsTopLeft],
  ["插件","跨端插件",Blocks],["本机","可用工具",Wrench],
  ["会话","会话记录",History],["模型","模型与语音",AudioLines],
] as const
const nodes=[
  ["worker","电脑",Monitor],["phone","手机",Smartphone],
  ["hub","开发板",CircuitBoard],["witness","服务器",Server],
] as const
type Sample = NonNullable<Awaited<ReturnType<NonNullable<NonNullable<Window["desktopApp"]>["computerLoad"]>>>>
const gb=(bytes:number)=>(bytes/1073741824).toFixed(1)

function Load(){
  const [sample,setSample]=useState<Sample>()
  const [cpu,setCpu]=useState<number[]>([])
  useEffect(()=>{
    let previous:Sample|undefined,stopped=false,timer=0
    async function poll(){
      if(stopped||document.hidden)return
      const next=await window.desktopApp?.computerLoad?.().catch(()=>null)
      if(stopped||document.hidden)return
      if(next){
        if(previous&&next.total>previous.total){
          const busy=100*(1-(next.idle-previous.idle)/(next.total-previous.total))
          setCpu(list=>[...list.slice(-32),Math.max(0,Math.min(100,Math.round(busy)))])
        }
        previous=next;setSample(next)
      }else{previous=undefined;setSample(undefined);setCpu([])}
      timer=window.setTimeout(poll,2000)
    }
    function change(){clearTimeout(timer);previous=undefined;if(!document.hidden)void poll()}
    document.addEventListener("visibilitychange",change);void poll()
    return ()=>{stopped=true;clearTimeout(timer);document.removeEventListener("visibilitychange",change)}
  },[])
  const used=sample?sample.memory-sample.free:0
  return <section className="ws-meter">
    <h2>电脑状态</h2>
    <div><Cpu/>处理器<b>{cpu.length?cpu.at(-1)+"%":"—"}</b></div>
    <svg className="ws-trend" viewBox="0 0 192 40" aria-label="最近一分钟 CPU 使用率">
      {[4,20,36].map(y=><path key={y} d={"M0 "+y+"h192"} stroke="currentColor" opacity=".17" strokeDasharray="3 4"/>)}
      <polyline points={cpu.map((v,i)=>(33-cpu.length+i)*6+","+(36-.32*v)).join(" ")} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round"/>
    </svg>
    <div><MemoryStick/>内存<b>{sample?Math.round(100*used/sample.memory)+"%":"—"}</b></div>
    <progress aria-label="内存占用" max={sample?.memory||1} value={used}/>
    <small>{sample?gb(used)+" / "+gb(sample.memory)+" GB":"正在读取本机信息"}</small>
  </section>
}

function Clock(){
  const [time,setTime]=useState(()=>new Date())
  useEffect(()=>{
    const timer=window.setInterval(()=>{if(!document.hidden)setTime(new Date())},10000)
    return ()=>clearInterval(timer)
  },[])
  return <section className="ws-time">
    <time>{time.toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",hour12:false})}</time>
    <small>{time.toLocaleDateString("zh-CN",{month:"long",day:"numeric",weekday:"long"})}</small>
  </section>
}

export function Workspace({info,open}:{info:MeshInfo|null;open:(tab:string)=>void}){
  return <>
    <aside className="workspace-rail ws-left app-no-drag" aria-label="设备概览">
      <Load/>
      <section className="ws-nodes">
        <h2>我的设备</h2>
        {nodes.map(([key,label,Icon])=>{
          const known=info&&!info.offline&&Array.isArray(info.roles)
          const online=known&&info.roles.includes(key)
          return <div key={key}><Icon/>{label}<small data-active={!!online}>{online?"在线":known?"离线":"未同步"}</small></div>
        })}
      </section>
    </aside>
    <aside className="workspace-rail ws-right app-no-drag" aria-label="工具导航">
      <Clock/>
      <section className="ws-links">
        <h2>常用功能</h2>
        {links.map(([key,name,Icon])=><button key={key} onClick={()=>open(key)}><Icon/>{name}<ChevronRight/></button>)}
      </section>
    </aside>
  </>
}
