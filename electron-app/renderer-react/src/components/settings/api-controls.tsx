import { useState, useLayoutEffect, useRef, type ReactNode } from "react"
import { ArrowLeft, Check, ChevronDown, CircleAlert, CircleCheck, Eye, EyeOff, KeyRound, LoaderCircle, PlugZap, ShieldCheck } from "lucide-react"

export type Kind = "asr"|"tts"|"text"
export const names = {text:"对话模型",asr:"语音识别",tts:"语音合成"}

export function Illustration({kind}:{kind:Kind}){
  const text=kind==="text"
  return <svg className="api-art" viewBox="0 0 148 100" aria-hidden="true" fill="none">
    <path d="M21 78a36 36 0 0 1 21-62h45v62z" fill="var(--art-bg)" transform="rotate(-13 63 52)"/>
    <circle cx="99" cy="55" r="35" fill="var(--art-2)"/>
    <path d="M37 31h52a21 21 0 0 1 21 21v3a21 21 0 0 1-21 21H60L41 88V76h-4a21 21 0 0 1-21-21v-3a21 21 0 0 1 21-21" fill="var(--tone)"/>
    {kind==="asr"?<g stroke="var(--on-tone)" strokeWidth="3.2" strokeLinecap="round">
      <rect x="57" y="38" width="12" height="20" rx="6" fill="var(--on-tone)"/>
      <path d="M50 52a13 13 0 0 0 26 0M63 65v5"/>
    </g>:text?[46,62,78].map(x=><circle key={x} cx={x} cy="54" r="4.6" fill="var(--on-tone)"/>):
      [7,17,30,13,23,12,5].map((h,i)=><path key={i} d={"M"+(39+i*8)+" "+(54-h/2)+"v"+h}
        stroke="var(--on-tone)" strokeWidth="4.6" strokeLinecap="round"/>)}
    <path d="M110 5c2 13 6 17 19 19-13 2-17 6-19 19-2-13-6-17-19-19 13-2 17-6 19-19" fill="var(--art-3)"/>
    <circle cx="20" cy="15" r="4.5" fill="var(--art-2)"/>
    <circle cx="136" cy="39" r="3" fill="var(--tone)"/>
  </svg>
}

export function Editor({kind,back,children,busy}:{kind:Kind;back:()=>void;children:ReactNode;busy:boolean}){
  const node=useRef<HTMLDivElement>(null)
  useLayoutEffect(()=>{
    const page=node.current?.closest(".pane-page")
    if(page)page.scrollTop=0
    const button=node.current?.querySelector("button")
    button?.focus({preventScroll:true})
  },[])
  function goBack(){
    if(busy)return
    const parent=node.current?.closest(".api-list")
    back()
    requestAnimationFrame(()=>parent?.querySelector<HTMLButtonElement>('.api-choice[data-kind="'+kind+'"]')?.focus({preventScroll:true}))
  }
  return <div className="api-editor" data-kind={kind} ref={node} onKeyDown={e=>{
    if(e.key==="Escape"&&!e.nativeEvent.isComposing&&node.current?.contains(e.target as Node)){
      e.stopPropagation();e.preventDefault();goBack()
    }
  }}>
    <div className="api-top">
      <button type="button" aria-label="返回模型与语音" className="api-round" disabled={busy} onClick={goBack}><ArrowLeft/></button>
      <span>模型与语音</span>
    </div>
    <div className="api-intro">
      <div><h2>{names[kind]}</h2><span>{kind==="text"?"选择服务商和模型":kind==="asr"?"把你的声音转成文字":"为回复选择声音"}</span></div>
      <Illustration kind={kind}/>
    </div>
    {children}
  </div>
}

export function Secret({value,onChange,saved,label}:{value:string;onChange:(v:string)=>void;saved:boolean;label:string}){
  const [visible,reveal]=useState(false)
  return <div className="api-field api-key">
    <label><span>API 密钥</span>
      <span className="api-input"><KeyRound/><input type={visible?"text":"password"} aria-label={label} autoComplete="off" spellCheck={false}
        placeholder={saved?"已保存，输入可替换":"粘贴密钥"} maxLength={512} value={value}
        onChange={e=>{if(!e.target.value)reveal(false);onChange(e.target.value)}}/></span>
    </label>
    {value&&<button type="button" className="api-round" aria-label={visible?"隐藏密钥":"显示密钥"} onClick={()=>reveal(!visible)}>{visible?<EyeOff/>:<Eye/>}</button>}
  </div>
}

export function Actions({busy,valid,changed=true,message,error,run,extra,disclosure,details}:
  {busy?:string;valid:boolean;changed?:boolean;message:string;error:boolean;run:(op:"test"|"apply")=>void;extra?:ReactNode;disclosure:string;details:string}){
  return <>
    <details className="api-hint">
      <summary><ShieldCheck/>{disclosure}<ChevronDown/></summary>
      <p>{details}</p>
    </details>
    <div className="api-foot">
      {message&&<output role="status" className="api-feedback" data-error={error}>{error?<CircleAlert/>:<CircleCheck/>}{message}</output>}
      <div className="model-actions">
        <button disabled={!valid||!!busy} onClick={()=>run("test")}>{busy==="test"?<LoaderCircle className="animate-spin"/>:<PlugZap/>}测试连接</button>
        <button disabled={!valid||!changed||!!busy} onClick={()=>run("apply")}>{busy==="apply"?<LoaderCircle className="animate-spin"/>:<Check/>}{changed?"验证并启用":"已选用"}</button>
      </div>
      {extra}
    </div>
  </>
}
