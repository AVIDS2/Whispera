import { useEffect, useState } from "react"
import { Bell, ChevronRight, CircleCheck, Layers, ShieldCheck, X } from "lucide-react"
import type { Center } from "./task-center"
import "./activity.css"

type Alert={id:string;text:string}
type Item={id:string;text:string;tag:string;done?:number}
export function IslandActivity({open,center,alerts,visit}:{open:boolean;center?:Center;alerts?:Alert[];visit:(page:string)=>void}){
  const [local,set]=useState<Alert[]>([])
  const [jobs,update]=useState<Center["jobs"]>([])
  const [hidden,dismiss]=useState<string[]>([])
  const [index,cycle]=useState(0)
  useEffect(()=>window.desktopApp?.onNotice?.(n=>set(prev=>[{id:n.id,text:n.body},...prev.filter(x=>x.id!==n.id)].slice(0,6))),[])
  useEffect(()=>window.desktopApp?.onActivity?.(update),[])
  const items:Item[]=[]
  for(const job of center?.jobs??jobs){
    const done=job.steps.filter(x=>x.state==="done").length
    const active=["queued","running"].includes(job.state)
    if(!active&&job.state!=="confirm"&&Date.now()/1000-job.created>60)continue
    items.push({id:job.id+job.state,text:job.name,tag:job.state==="confirm"?"待确认":active?"进度 "+done+"/"+job.steps.length:job.state==="done"?"已完成":"查看结果",
      done:active?done/Math.max(1,job.steps.length):undefined})
  }
  for(const n of alerts??local)items.push({id:n.id,text:n.text,tag:"提醒"})
  const available=items.filter(x=>!hidden.includes(x.id))
  const item=available[index%available.length]
  if(!item)return null
  const Icon=item.tag==="待确认"?ShieldCheck:item.tag==="提醒"?Bell:item.tag==="已完成"?CircleCheck:Layers
  const close=()=>dismiss(prev=>[item.id,...prev.slice(0,39)])
  return <div className="island-activity" data-off={open} aria-hidden={open}>
    <button disabled={open} key={item.id} onClick={()=>{visit(item.tag==="提醒"||item.text==="本机计划"?"工作台":"任务");close()}}>
      <Icon/><b>{item.tag}</b><span aria-live="polite">{item.text}</span>
      {item.done!==undefined&&<i style={{transform:"scaleX("+item.done+")"}}/>}
    </button>
    {available.length>1&&<button disabled={open} aria-label="下一条动态" onClick={()=>cycle(index+1)}>{1+index%available.length}/{available.length}<ChevronRight/></button>}
    <button disabled={open} aria-label="收起这条动态" onClick={close}><X/></button>
  </div>
}
