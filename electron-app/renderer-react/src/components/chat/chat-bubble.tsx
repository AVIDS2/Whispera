import { lazy, memo, Suspense, useState } from "react"
import { Check, Copy, RotateCcw, Pencil } from "lucide-react"
import { JarvisLogo } from "@/components/ui/jarvis-logo"
import type { ConversationMessage } from "@/lib/realtime-store"
import "./conversation.css"

const Streamdown = lazy(() => import("streamdown").then(module => ({default:module.Streamdown})))
const clock = new Intl.DateTimeFormat("zh-CN",{hour:"2-digit",minute:"2-digit"})
const omit = ["img","iframe","audio","video","script","style","object","embed","form","input","svg","source","link","meta"]
const components = { a: ({children}:{children?:React.ReactNode}) => <span>{children}</span> }
type Props = {
  message:ConversationMessage; retry?:()=>void; edit?:(text:string)=>Promise<boolean>
  locked?:boolean;replace?:boolean;limit?:number
}

const Answer=memo(function Answer({text,streaming}:{text:string;streaming:boolean}){
  const plain = <span className="chat-partial">{text}</span>
  return streaming ? plain : <Suspense fallback={plain}>
    <Streamdown controls={false} isAnimating={false} skipHtml disallowedElements={omit} components={components}>{text}</Streamdown>
  </Suspense>
})

export const ChatBubble=memo(function ChatBubble({message:m,retry,edit,locked,replace,limit}:Props){
  const [draft,setDraft]=useState<string|null>(null)
  const [saving,setSaving]=useState(false)
  async function submit(){
    if(!draft?.trim()||locked||saving||!edit)return
    setSaving(true)
    try{if(await edit(draft.trim()))setDraft(null)}finally{setSaving(false)}
  }
  const [copy,setCopy]=useState("")
  if(m.role==="system")return <div className="chat-event">{m.text}</div>
  const user=m.role==="user"
  async function copyText(){
    try{await navigator.clipboard.writeText(m.text);setCopy("已复制")}
    catch{setCopy("请选中文字复制")}
    window.setTimeout(()=>setCopy(""),2200)
  }
  return <article className="chat-turn" data-role={m.role} data-error={!!m.error}>
    {!user&&<div className="chat-by"><JarvisLogo/>栖络</div>}
    {m.tool&&<div role="status" className="chat-event">{m.tool.name} · {m.tool.status}</div>}
    {draft!==null&&edit?<form className="bubble-edit" onSubmit={e=>{e.preventDefault();void submit()}}>
      <textarea autoFocus rows={2} value={draft} maxLength={limit} aria-label="修改原消息"
        onFocus={e=>e.currentTarget.setSelectionRange(e.currentTarget.value.length,e.currentTarget.value.length)}
        onChange={e=>setDraft(e.target.value)}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing)return
          if(e.key==="Escape"){e.preventDefault();e.stopPropagation();setDraft(null)}
          if(e.key==="Enter"&&!e.shiftKey&&!limit){e.preventDefault();void submit()}
        }}/>
      <div><button type="button" disabled={saving} onClick={()=>setDraft(null)}>取消</button>
        <button type="submit" disabled={locked||saving||!draft.trim()}>{saving?"发送中…":replace?"修改并发送":"作为新消息发送"}</button></div>
    </form>:<div className="chat-text">
      {user||m.error?m.text:<Answer text={m.text} streaming={!!m.streaming}/>}
      {m.streaming&&<span className="chat-live" aria-label="生成中"/>}
    </div>}
    {!!m.revisions?.length&&draft===null&&<details className="bubble-revisions"><summary>查看修改前的对话 · {m.revisions.length}</summary>
      {m.revisions.map((v,i)=><section key={i}><strong>{v.question}</strong><p>{v.answer}</p></section>)}
    </details>}
    {!m.streaming&&draft===null&&<footer>
      <time>{clock.format(m.createdAt)}</time>
      <button aria-label="复制消息" title="复制" onClick={copyText}>{copy==="已复制"?<Check/>:<Copy/>}</button>
      {edit&&<button title="编辑后重新发送" aria-label="编辑消息" onClick={()=>setDraft(m.text)}><Pencil/></button>}
      {retry&&<button title="重新生成" aria-label="重新生成" onClick={retry}><RotateCcw/></button>}
      <span role="status">{copy}</span>
    </footer>}
  </article>
})
