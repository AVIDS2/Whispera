import { useEffect, useState } from "react"
import { ChevronRight, Mic, Volume2, Globe2, Box, AudioLines } from "lucide-react"
import { Actions, Editor, Secret, names } from "./api-controls"
import { mobile, native } from "@/lib/realtime-store"

type Kind="asr"|"tts"
type Config={baseUrl?:string; model?:string; voice?:string; ms?:number}
type Result={ok:boolean;data?:Config;request?:string}
type Action="read"|"test"|"apply"|"remove"

export function EndpointFields({base,model,voice,onBase,onModel,onVoice,placeholder}:
  {base:string;model:string;voice?:string;onBase:(x:string)=>void;onModel:(x:string)=>void;
   onVoice?:(x:string)=>void;placeholder:string}){
  return <>
    <label className="api-field"><span>接口地址</span><span className="api-input"><Globe2/>
      <input type="url" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={480}
        value={base} placeholder="https://api.example.com/v1" onChange={e=>onBase(e.target.value)}/>
      </span>
    </label>
    <label className="api-field"><span>模型 ID</span><span className="api-input"><Box/>
      <input autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={160}
        value={model} placeholder={placeholder} onChange={e=>onModel(e.target.value)}/>
      </span>
    </label>
    {onVoice&&<label className="api-field"><span>音色 ID</span><span className="api-input"><AudioLines/>
      <input autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={160}
        value={voice} placeholder="例如 alloy" onChange={e=>onVoice(e.target.value)}/>
      </span>
    </label>}
  </>
}
let serial=0
async function call(kind:Kind,op:Action,values:Config & {secret?:string}){
  const request=Date.now()+"-"+(++serial)
  const msg={type:"speechApi",kind,op,request,...values}
  if(!mobile){
    const app=(window as unknown as {desktopApp?:{modelRequest:(m:object)=>Promise<Result>}}).desktopApp
    return await app?.modelRequest(msg)??{ok:false}
  }
  return new Promise<Result>(resolve=>{
    function done(value:Result){clearTimeout(timer);window.removeEventListener("speech.result",listener);resolve(value)}
    function listener(e:Event){
      const response=(e as CustomEvent<Result>).detail
      if(response.request===request)done(response)
    }
    const timer=setTimeout(()=>done({ok:false}),32000)
    window.addEventListener("speech.result",listener)
    native("speechApi",JSON.stringify(msg))
  })
}

export function SpeechRow({kind,change,builtin}:{kind:Kind;builtin:string;change:(kind:Kind,name:string)=>void}){
  const tts=kind==="tts"
  const [open,expand]=useState(false)
  const [current,setCurrent]=useState<Config>()
  const [draft,setDraft]=useState<Config>({})
  const [secret,key]=useState("")
  const [busy,setBusy]=useState<Action>()
  const [error,fail]=useState(false)
  const [message,show]=useState("")
  const [confirm,ask]=useState(false)
  const same=!!current?.baseUrl&&current.baseUrl===draft.baseUrl?.trim()
  const valid=!!draft.model?.trim()&&!!draft.baseUrl?.trim()&&(!tts||!!draft.voice?.trim())&&(same||!!secret.trim())
  function edit(changes:Config){
    if("baseUrl" in changes)key("")
    setDraft({...draft,...changes});show("");ask(false);fail(false)
  }
  useEffect(()=>{
    let active=true
    void call(kind,"read",{}).then(r=>{
      if(!active)return
      if(r.ok&&r.data){setCurrent(r.data);setDraft(r.data);change(kind,r.data.model||"")}
      else{fail(true);show("读取配置失败，请检查语音服务或更新客户端。")}
    }).catch(()=>{if(active){fail(true);show("无法读取配置")}})
    return ()=>{active=false}
  },[kind])
  async function run(op:Action){
    setBusy(op);show("");fail(false);ask(false)
    try{
      const r=await call(kind,op,op==="remove"?{}:{baseUrl:draft.baseUrl?.trim(),model:draft.model?.trim(),
        voice:draft.voice?.trim()||"",secret:secret.trim()})
      if(!r.ok||!r.data)throw Error()
      if(op==="test"){show("连接正常 · "+r.data.ms+" ms"+(changed?"，尚未启用":""));return}
      setCurrent(r.data);setDraft(r.data);change(kind,r.data.model||"");key("")
      if(!mobile)window.dispatchEvent(new Event("qilo:voice-config"))
      show((op==="remove"?"已移除接口":"已验证并保存")+(mobile?"，下一轮生效":"。本地模式不会发送至云端，已连接的语音需重新启动。"))
    }catch{fail(true);show("操作失败，原配置保留。请核对地址、密钥、模型和返回格式。")}
    finally{setBusy(undefined)}
  }
  const Image=tts?Volume2:Mic
  const label=current?.model||(!current?(error?"配置读取失败":"读取中…"):builtin)
  const changed=!same||draft.model!==current?.model||(tts&&draft.voice!==current?.voice)||!!secret
  function reset(){ask(false);key("");setDraft(current||{});if(current){show("");fail(false)}}
  if(!open)return <button className="api-choice" data-kind={kind} disabled={!current&&!error}
      onClick={()=>{reset();expand(true)}}>
    <span className="api-glyph"><Image/></span>
    <span>{names[kind]}<small>{label}{tts&&current?.voice?" · "+current.voice:""}</small></span><ChevronRight/>
  </button>
  return <Editor kind={kind} busy={!!busy} back={()=>{reset();expand(false)}}>
    <div className="api-section">自定义 API · OpenAI 兼容</div>
    <fieldset disabled={!!busy}>
      <EndpointFields base={draft.baseUrl||""} model={draft.model||""} onBase={baseUrl=>edit({baseUrl})}
        onModel={model=>edit({model})} placeholder={tts?"例如 tts-1":"例如 whisper-1"}
        voice={draft.voice||""} onVoice={tts?voice=>edit({voice}):undefined}/>
      <Secret label={tts?"合成密钥":"识别密钥"} value={secret} saved={same} onChange={value=>{edit({});key(value)}}/>
    </fieldset>
    <Actions {...{busy,valid,changed,message,error,run}}
      disclosure={tts?"将朗读内容发给服务商，可能计费":"将录音发给服务商，可能计费"}
      details={(tts?"通过 /audio/speech 请求单声道 PCM16。未标注采样率时按 24 kHz 播放。测试会合成「你好」。":"断句后将 WAV 录音发往 /audio/transcriptions，读取 JSON。测试用一秒静音。")+
        (mobile?"密钥保存在手机，仅支持 HTTPS。识别和合成都用云端时，按住说话无需下载语音包。连续对话仍需本地字幕模型。":"密钥由 Windows 加密保存。使用 HTTPS 或本机回环 HTTP。启用后优先于内置引擎。")}
      extra={(current?.baseUrl||!current&&error)&&<button className="model-forget" disabled={!!busy}
        onClick={()=>confirm?run("remove"):ask(true)}>{confirm?"确认删除此接口和密钥":mobile?"恢复内置引擎":"移除接口"}</button>}/>
  </Editor>
}
