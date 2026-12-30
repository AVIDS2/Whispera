import {useEffect,useRef,useState} from "react"
import {ArrowUp, ChevronDown, MessagesSquare, Square} from "lucide-react"
import "./shared-thread.css"

type Item={id:string;name:string;state:string}
export type Turn={id:string;seq:number;source:string;owner:string;phase:string;question:string;answer:string;tasks:Item[];helpers?:{site:string;phase:string}[];stamp?:number}
export type Flow={before?:number|null;through?:number;generation?:number;nodes:string[];turns:Turn[]}
const names:Record<string,string>={initiative:"主动目标",vps:"服务器",phone:"手机",pc:"电脑",x3:"开发板"}
const labels:Record<string,string>={queued:"排队中",running:"执行中",failed:"未完成",interrupted:"已中断",confirm:"待确认",cancelled:"已取消",done:"完成",partial:"部分完成"}
export function SharedThread({flow,busy,offline,send,openJob,initialOpen}:{
  flow:Flow;initialOpen?:boolean;busy:boolean;offline:boolean;send:(op:string,fields:Record<string,unknown>)=>void;openJob:(id:string)=>void
}){
  const [open,setOpen]=useState(initialOpen??false)
  const [chosen,setOwner]=useState("")
  const owner=chosen||flow.nodes[0]||""
  const [draft,setDraft]=useState("")
  const scroll=useRef<HTMLDivElement>(null)
  const follow=useRef(true)
  const running=flow.turns.filter(t=>["running","queued"].includes(t.phase))
  const tail=flow.turns.at(-1)
  useEffect(()=>{
    if(open&&follow.current&&scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight
  },[open,flow.turns])
  const disabled=busy||offline||!draft.trim()||running.length>=3||!flow.nodes.includes(owner)
  const submit=()=>{
    if(disabled)return
    follow.current=true
    send("talk",{text:draft.trim(),owner})
    setDraft("")
  }
  return <section className="sf" aria-label="共享对话">
    <button className="sf-toggle" aria-expanded={open} onClick={()=>{follow.current=true;setOpen(!open)}}>
      <MessagesSquare/><span>共享对话<small>{offline?"重新连接中…":running.length?names[running[0].owner]+" 正在处理":tail?.question??"在另一台设备上接着聊"}</small></span>
      <ChevronDown/>
    </button>
    {open&&<>
      <div className="sf-feed" ref={scroll} onScroll={e=>{const v=e.currentTarget;follow.current=v.scrollHeight-v.clientHeight-v.scrollTop<48}}>
        {!flow.turns.length&&<p>选择负责本轮的终端，它可以安排其他在线设备协作。对话和任务进度自动同步。Pi 会整理长对话，原文可在主对话中查看。</p>}
        {flow.turns.map(t=><section key={t.id}>
          <div className="sf-user">{t.question}</div>
          <div className="sf-line">{names[t.source]} 发起 · {names[t.owner]} 处理 {t.phase!=="done"&&" · "+labels[t.phase]}
          {["running","queued"].includes(t.phase)&&<button title="停止后续推理，已提交的任务需单独取消" disabled={busy||offline} onClick={()=>send("halt",{id:t.id})}><Square/>停止推理</button>}</div>
          {t.helpers?.map((h,i)=><small key={i}>{names[h.site]} 协作 · {labels[h.phase]}</small>)}
          {t.tasks.map(task=><button className="sf-task" key={task.id} onClick={()=>openJob(task.id)}>{task.name} · {labels[task.state]}</button>)}
          {t.answer&&<div className="sf-answer">{t.answer}</div>}
          {["failed","interrupted"].includes(t.phase)&&<small>请先核对已提交的任务，避免重复操作。</small>}
        </section>)}
      </div>
      <div className="sf-target"><span>本轮交给</span>{flow.nodes.map(s=>
        <button key={s} disabled={!flow.nodes.includes(s)} aria-pressed={s===owner} onClick={()=>setOwner(s)}>{names[s]}</button>)}</div>
      <div className="sf-compose">
        <textarea rows={2} value={draft} onChange={e=>setDraft(e.target.value)}
          onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit()}}}
          aria-label="发送共享消息" placeholder={flow.nodes.includes(owner)?"接着聊，或交给它一个任务":"该终端离线，请切换"} />
        <button onClick={submit} aria-label="发送到共享对话" disabled={disabled}><ArrowUp/></button>
      </div>
      <small>随身服务保留共享原文和 Pi 摘要。任务权限沿用当前配对。</small>
    </>}
  </section>
}
