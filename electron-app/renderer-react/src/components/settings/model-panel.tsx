import { useEffect, useState } from "react"
import { ChevronRight, MessagesSquare } from "lucide-react"
import { mobile, phoneSend, useRealtimeStore } from "@/lib/realtime-store"
import "./model-panel.css"
import { VoiceProfiles } from "./voice-profiles"

type Model = {id:string;name:string;context:number}
type Provider = {id:string;name:string;preferred:string;baseUrl?:string;models:Model[];configured:boolean;custom:boolean}
type Profile = {provider:string;model:string;providers:Provider[]}
type Result = {ok:boolean;data?:Profile & {ms?:number}}
type Request = {type:string;provider?:string;model?:string;baseUrl?:string;secret?:string}
import { EndpointFields, SpeechRow } from "./speech-api"
import { Actions, Editor, Secret } from "./api-controls"
import { RuntimeSettingsPanel } from "./runtime-settings"
import { Network } from "lucide-react"
import { logos } from "./provider-icons"
import { Command, CommandInput, CommandItem, CommandList, CommandEmpty } from "@/components/ui/command"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"

function Mark({id}:{id:string}){
  if(id==="custom")return <span className="provider-mark api-mark"><Network/></span>
  return <span className="provider-mark"><img src={logos[id]} alt="" width="24" height="24"/></span>
}

async function request(m:Request):Promise<Result>{
  if(!mobile){
    const app=(window as unknown as {desktopApp?:{modelRequest:(m:Request)=>Promise<Result>}}).desktopApp
    return await app?.modelRequest(m)??{ok:false}
  }
  return new Promise(resolve=>{
    function finish(value:Result){clearTimeout(timer);window.removeEventListener("model.result",listener);resolve(value)}
    function listener(e:Event){finish((e as CustomEvent<Result>).detail)}
    const timer=setTimeout(()=>finish({ok:false}),25000)
    window.addEventListener("model.result",listener)
    phoneSend(m.type,{...m})
  })
}

export function ModelPanel({devices}:{devices:()=>void}){
  const {phone,phoneVoice,backend}=useRealtimeStore()
  const enabled=!mobile||!!(phone?.cloud&&phoneVoice)
  const [profile,setProfile]=useState<Profile>()
  const [id,select]=useState("")
  const [model,setModel]=useState("")
  const [picker,pick]=useState<"provider"|"model"|null>(null)
  const [query,search]=useState("")
  const [base,setBase]=useState("")
  const [secret,enter]=useState("")
  const [open,expand]=useState(false)
  const [builtins,setBuiltins]=useState(mobile?{asr:"Paraformer · 本地",tts:"VITS · 本地"}:{asr:"内置引擎",tts:"内置引擎"})
  const [speech,setSpeech]=useState({asr:"",tts:""})
  const change=(kind:"asr"|"tts",model:string)=>setSpeech(s=>({...s,[kind]:model}))
  const [working,wait]=useState("")
  const [message,show]=useState("")
  const [failed,fail]=useState(false)
  const [confirm,ask]=useState(false)
  const provider=profile?.providers.find(p=>p.id===id)
  const current=provider?.models.find(m=>m.id===model)
  const custom=id==="custom"
  const matching=!custom||base.trim()===provider?.baseUrl
  const changed=id!==profile?.provider||model!==profile?.model||!!secret||!matching
  const valid=!!((custom?!!model.trim()&&!!base.trim():!!current)&&(!!secret.trim()||matching&&provider?.configured))
  function reset(){show("");fail(false);ask(false);search("");pick(null)}
  async function run(type:string){
    wait(type);reset()
    try{
      const result=await request({type,provider:id,model:model.trim(),baseUrl:custom?base.trim():undefined,secret:["test","apply"].includes(type)?secret.trim():undefined})
      if(!result.ok||!result.data)throw Error()
      if(type==="test"){show("连接正常 · "+result.data.ms+" ms");return}
      setBase(result.data.providers.find(p=>p.id==="custom")?.baseUrl||"");setProfile(result.data);select(result.data.provider);setModel(result.data.model);enter("")
      if(type==="apply")show(mobile?"已启用，下次随身对话生效":"已保存，重启桌面语音服务后生效")
      if(type==="remove")show("已移除自填密钥")
    }catch{
      fail(true)
      show(type==="models"?"模型目录暂不可用":"未能完成操作，请检查密钥、模型权限与网络")
    }finally{wait("")}
  }
  useEffect(()=>{if(enabled)void run("models");else {enter("");setProfile(undefined)}},[enabled])
  const title=mobile?"随身模型与接口":"模型与接口"
  function close(){
    reset();expand(false);enter("")
    if(profile){select(profile.provider);setModel(profile.model);setBase(profile.providers.find(p=>p.id==="custom")?.baseUrl||"")}
  }
  if(!enabled)return <div className="model-hub">
    <h3>模型与语音</h3>
    <p className="pane-note">{phone?.lan?"当前使用电脑的模型和语音。切换随身模式后，可在手机上单独设置。":phone?.portable&&!phoneVoice?"此设备未获得对话权限。请用电脑生成允许对话的随身码后重新配对。":"连接随身服务后可在手机上独立选择模型和语音。"}</p>
    <button className="device-entry" onClick={devices}>设备管理与扫码配对<ChevronRight/></button>
  </div>

  const providers=profile?.providers||[]
  const options=picker==="model"?provider?.models||[]:[
    ...providers.filter(p=>p.id===id),
    ...providers.filter(p=>p.id==="custom"&&id!=="custom"),
    ...providers.filter(p=>p.id!==id&&p.id!=="custom")
  ]
  const matches=options.filter(o=>(o.name+" "+o.id).toLowerCase().includes(query.toLowerCase().trim()))
  return <section className="model-hub">
    {!mobile&&<VoiceProfiles/>}
    <div className="api-section">{title}</div>
    <div className="api-list">
      {open&&provider&&profile?<Editor kind="text" back={close} busy={!!working}>
    <Dialog open={!!picker} onOpenChange={open=>{if(!open)reset()}}>
      <DialogContent className="provider-dialog app-no-drag">
        <DialogTitle>{picker==="model"?"选择模型":"选择提供商"}</DialogTitle>
        <DialogDescription className="sr-only">输入名称搜索，用方向键选择，回车确认。</DialogDescription>
        <Command shouldFilter={false} label="搜索可用模型">
          <CommandInput placeholder={picker==="provider"?"搜索提供商":"搜索模型名称或 ID"} value={query} onValueChange={search}/>
          <CommandList>
            <CommandEmpty>没有找到结果，试试其他名称</CommandEmpty>
            {matches.map(item=><CommandItem value={item.id} key={item.id}
              data-checked={item.id===(picker==="model"?model:id)} onSelect={()=>{
                if("preferred" in item){
                  if(item.id!==id){select(item.id);setBase(item.baseUrl||"");setModel(item.id===profile.provider?profile.model:item.preferred);enter("")}
                }else setModel(item.id)
                reset()
              }}>
              <Mark id={"preferred" in item?item.id:id}/>
              <span className="provider-label">{item.name}<small>{"preferred" in item?(item.configured?"已配置":"未配置"):item.id}</small></span>
            </CommandItem>)}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
      <fieldset disabled={!!working}>
        <button className="model-row" onClick={()=>pick("provider")}><Mark id={id}/>
          <span><small>提供商</small>{provider.name}</span><ChevronRight/></button>
        {custom?<EndpointFields base={base} model={model} placeholder="填服务商提供的模型 ID"
          onBase={v=>{setBase(v);enter("");reset()}} onModel={v=>{setModel(v);reset()}}/>:
        <button className="model-row" onClick={()=>pick("model")}>
          <span><small>模型{current?.context?" · "+new Intl.NumberFormat("en",{notation:"compact"}).format(current.context)+" 上下文":""}</small>{current?.name||model}</span><ChevronRight/></button>}
        <Secret key={id} label="API 密钥" saved={!!(matching&&provider.configured)} value={secret} onChange={v=>{enter(v);reset()}}/>
      </fieldset>
      <Actions busy={working} valid={valid} changed={changed} message={message} error={failed} run={run}
        disclosure={(mobile?"密钥保存在配对的随身服务上":"密钥由 Windows 加密保存")+"，测试可能计费"}
        details={(custom?"使用支持工具调用的流式 /chat/completions 接口。"+(mobile?"仅限公网 HTTPS 域名和默认端口。":"支持 HTTPS 或本机回环 HTTP。"):"")+"对话、相关记忆和工具结果会发给选定的模型。"}
        extra={provider.custom&&<button className="model-forget" disabled={!!working} onClick={()=>confirm?run("remove"):ask(true)}>{confirm?"确认移除密钥":"移除自填密钥"}</button>}/>
      {mobile&&changed&&<p className="pane-note">切换后将清空随身对话上下文。</p>}
    </Editor>:<button className="api-choice" data-kind="text" disabled={!provider&&!failed}
      onClick={()=>{if(provider){reset();expand(true)}else void run("models")}}>
      {provider?<Mark id={id}/>:<span className="api-glyph"><MessagesSquare/></span>}
      <span>对话模型<small>{provider?current?.name||model:failed?"暂时无法读取，点击重试":"正在读取…"}</small></span>
      <ChevronRight/>
    </button>}
    {(!mobile||phone?.portable)&&backend.profile!=="local"&&<>
      <SpeechRow kind="asr" builtin={builtins.asr} change={change}/>
      <SpeechRow kind="tts" builtin={builtins.tts} change={change}/>
    </>}
    </div>
    {mobile&&<button className="device-entry" onClick={devices}>设备管理<ChevronRight/></button>}
    {mobile&&<p className="pane-note">{phone?.pcSpeech?"当前使用电脑的语音设置":"手机语音 · 支持连续对话和打断"}</p>}
    {!mobile&&<RuntimeSettingsPanel key={backend.profile+JSON.stringify(backend.missing)} custom={backend.profile==="local"?{asr:"",tts:""}:speech} onBuiltins={setBuiltins}/>}
  </section>
}
