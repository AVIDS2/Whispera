import {useEffect,useRef,useState} from "react"
import {ArrowDownToLine, ArrowUpFromLine, Bell, BookOpen, Check, ChevronDown, Code2, FileText, LoaderCircle, Search, Trash2} from "lucide-react"
import {mobile,native,phoneSend} from "@/lib/realtime-store"
import "./workbench.css"

type Doc={id:string;name:string;size:number;stamp:number;origin:string;chunks:number}
type Hit=Pick<Doc,"id"|"name">&{page:number;excerpt:string}
type Prefs={daily:number;events:number}
type Result={files?:Doc[];hits?:Hit[];prefs?:Prefs;used?:number;error?:string;project?:string;cancelled?:boolean;saved?:boolean;nonce?:string}
const size=(n:number)=>n>1048575?(n/1048576).toFixed(1)+" MB":Math.ceil(n/1024)+" KB"
const pad=(n:number)=>String(n).padStart(2,"0")

let pending=Promise.resolve()
export function call(packet:Record<string,unknown>):Promise<Result>{
  if(!mobile)return window.desktopApp!.kernel!(packet) as Promise<Result>
  const task=pending.then(()=>new Promise<Result>((resolve,reject)=>{
    const reply=(event:Event)=>{
      const data=(event as CustomEvent<Result>).detail
      if(data.nonce!==packet.nonce)return
      close();resolve(data)
    }
    const close=()=>{window.removeEventListener("drive.reply",reply);clearTimeout(timer)}
    const timer=setTimeout(()=>{close();reject(Error("timeout"))},120000)
    window.addEventListener("drive.reply",reply)
    native("drive",JSON.stringify(packet))
  }))
  pending=task.then(()=>{},()=>{})
  return task
}

export function Workbench({device,project,canCode,canRead,onTask}:{device?:string;project?:string;canCode:boolean;canRead:boolean;onTask:()=>void}){
  const [data,setData]=useState<Result>({})
  const [query,setQuery]=useState("")
  const [goal,setGoal]=useState("")
  const [status,setStatus]=useState("")
  const [loading,setLoading]=useState("")
  const [deleting,setDeleting]=useState("")
  const [bound,setBound]=useState(project)
  const [prefs,setPrefs]=useState<Prefs>({events:0,daily:-1})
  const [options,setOptions]=useState(false)
  const inFlight=useRef(false)
  const alive=useRef(true)
  async function submit(action:string,fields:Record<string,unknown>={}){
    if(inFlight.current)return
    inFlight.current=true
    setLoading(action);setStatus("")
    try{
      const message={nonce:crypto.randomUUID(),device,...fields}
      const op=action==="bind"?"bind":action==="code"?"run":"drive"
      if(mobile&&action==="code"){phoneSend("kernel",{...message,op});onTask();return}
      const r=await call({...message,op,action})
      if(!alive.current||r?.cancelled)return
      if(!r||r.error){setStatus(r?.error??"请检查设备授权与连接");return}
      if(r.project!==undefined)setBound(r.project)
      if(r.files){setData(r);if(r.prefs)setPrefs(r.prefs)}
      if(r.hits)setData(v=>({...v,hits:r.hits}))
      if(action==="code")onTask()
      if(action==="download"&&(!mobile||r.saved))setStatus("文件已保存并核对")
      if(action==="prefs")setStatus("提醒设置已保存")
      if(action==="delete")setDeleting("")
    }catch{setStatus("连接失败，请检查网络后重试")}
    finally{inFlight.current=false;if(alive.current)setLoading("")}
  }
  useEffect(()=>{
    alive.current=true
    if(canRead)void submit("list")
    return ()=>{alive.current=false}
  },[device,canRead])
  const busy=!!loading
  return <div className="workbench">
    <div className="wb-head"><BookOpen/><strong>个人资料库</strong>
      <button className="wb-action" disabled={!canRead||busy} onClick={()=>submit("upload")}><ArrowUpFromLine/>添加文件</button>
    </div>
    {!canRead?<p>配对时勾选共享记忆，并开启文件与知识库插件。</p>:<>
      <p>{size(data.used??0)} / 64 MB · 单份 8 MB · PDF、Word 与文本可检索</p>
      <form onSubmit={e=>{e.preventDefault();if(query.trim())void submit("search",{query:query.trim()})}}>
        <input aria-label="搜索资料" value={query} maxLength={180} placeholder="搜索原文，或在对话中提问" onChange={e=>{setQuery(e.target.value);setData(v=>({...v,hits:undefined}))}}/>
        <button title="检索" aria-label="检索原文" disabled={busy||!query.trim()}><Search/></button>
      </form>
      {data.hits&&<div className="wb-hits">{!data.hits.length&&<p>没有找到对应的原文</p>}
        {data.hits.map((h,i)=><article key={i}><b>{h.name} · 第 {h.page} 页</b><div>{h.excerpt}</div></article>)}</div>}
      {data.files?.map(f=><div key={f.id} className="wb-file"><FileText/>
        <div><strong>{f.name}</strong><p>{f.origin} · {size(f.size)} · {f.chunks?"可检索":"仅原件"}</p></div>
        <button disabled={busy} aria-label={"下载 "+f.name} onClick={()=>submit("download",{id:f.id,name:f.name})}><ArrowDownToLine/></button>
        <button disabled={busy} aria-label={"删除 "+f.name} onClick={()=>setDeleting(f.id===deleting?"":f.id)}><Trash2/></button>
        {deleting===f.id&&<div className="wb-confirm">原件与索引会删除，近期对话上下文会清空。
          <button onClick={()=>submit("delete",{id:f.id})} disabled={busy}>确认删除</button></div>}
      </div>)}
      {data.files&&!data.files.length&&<p>添加第一份资料，两端即可取用。</p>}
      <button className="wb-disclose" aria-expanded={options} onClick={()=>setOptions(!options)}><Bell/>主动助手<small>{prefs.events||prefs.daily>=0?"已设置":"未开启"}</small><ChevronDown/></button>
      <div className="wb-fold" data-open={options} inert={!options}><div>
        <label><input type="checkbox" checked={!!prefs.events} onChange={e=>setPrefs({...prefs,events:+e.target.checked})}/>新文件与任务结果提醒</label>
        <label><input type="checkbox" checked={prefs.daily>=0} onChange={e=>setPrefs({...prefs,daily:e.target.checked?480:-1})}/>每日简报 · 北京时间</label>
        {prefs.daily>=0&&<input type="time" value={pad(Math.floor(prefs.daily/60))+":"+pad(prefs.daily%60)} onChange={e=>{if(e.target.value){const [h,m]=e.target.value.split(":").map(Number);setPrefs({...prefs,daily:h*60+m})}}}/>}
        <button className="wb-action" disabled={busy} onClick={()=>submit("prefs",{daily:prefs.daily,events:!!prefs.events})}><Check/>保存提醒</button>
      </div></div>
    </>}
    <div role="status">{busy?<><LoaderCircle className="tc-spin"/>{loading==="upload"?"正在上传并建立索引…":"正在处理…"}</>:status}</div>
    <div className="wb-head"><Code2/><strong>编程代理</strong>
      {!mobile&&canCode&&<button disabled={busy} onClick={()=>submit("bind",{remove:!!bound})}>{bound?"解除授权":"选择项目"}</button>}
    </div>
    {!canCode?<p>请检查跨端插件授权与编程代理开关。</p>:<>
      <p>{mobile?"在电脑工作台先授权 Git 项目。":bound?"已授权 · "+bound:"选择要授权的 Git 项目。"} 修改保存在独立分支，提交后需确认。</p>
      <textarea maxLength={180} value={goal} onChange={e=>setGoal(e.target.value)} placeholder="例如，修复账单模块的金额计算并验证" aria-label="编程任务"/>
      <button className="wb-action" disabled={busy||!goal.trim()||(!mobile&&!bound)} onClick={()=>submit("code",{kind:"code",arg:goal.trim()})}>创建任务</button>
    </>}
  </div>
}
