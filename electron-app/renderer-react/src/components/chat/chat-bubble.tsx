import { memo, useState } from "react"
import { Check, Copy, RotateCcw, Pencil } from "lucide-react"
import { Streamdown } from "streamdown"
import { JarvisLogo } from "@/components/ui/jarvis-logo"
import type { ConversationMessage } from "@/lib/realtime-store"
import "./conversation.css"

const clock = new Intl.DateTimeFormat("zh-CN",{hour:"2-digit",minute:"2-digit"})
const omit = ["img","iframe","audio","video","script","style","object","embed","form","input","svg","source","link","meta"]
const components = { a: ({children}:{children?:React.ReactNode}) => <span>{children}</span> }
type Props = {message:ConversationMessage;retry?:()=>void; edit?:(text:string)=>void}

export const ChatBubble=memo(function ChatBubble({message:m,retry,edit}:Props){
  const [copy,setCopy]=useState("")
  if(m.role==="system")return <div className="chat-event">{m.text}</div>
  const user=m.role==="user"
  async function copyText(){
    try{await navigator.clipboard.writeText(m.text);setCopy("已复制")}
    catch{setCopy("请选中文字复制")}
    window.setTimeout(()=>setCopy(""),2200)
  }
  return <article className="chat-turn" data-role={m.role} data-error={!!m.error}>
    {!user&&<div className="chat-by"><JarvisLogo/>Jarvis</div>}
    {m.tool&&<div role="status" className="chat-event">{m.tool.name} · {m.tool.status}</div>}
    <div className="chat-text">
      {user||m.error?m.text:<Streamdown controls={false} isAnimating={!!m.streaming} skipHtml disallowedElements={omit} components={components}>{m.text}</Streamdown>}
      {m.streaming&&<span className="chat-live" aria-label="生成中"/>}
    </div>
    {!m.streaming&&<footer>
      <time>{clock.format(m.createdAt)}</time>
      <button aria-label="复制消息" title="复制" onClick={copyText}>{copy==="已复制"?<Check/>:<Copy/>}</button>
      {edit&&<button title="编辑后重新发送" aria-label="编辑消息" onClick={()=>edit(m.text)}><Pencil/></button>}
      {retry&&<button title="重新生成" aria-label="重新生成" onClick={retry}><RotateCcw/></button>}
      <span role="status">{copy}</span>
    </footer>}
  </article>
})
