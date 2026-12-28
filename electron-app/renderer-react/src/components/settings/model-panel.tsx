import { useEffect, useState } from "react"
import { ChevronRight, Eye, EyeOff, KeyRound, LoaderCircle, ShieldCheck } from "lucide-react"
import { mobile, phoneSend, useRealtimeStore } from "@/lib/realtime-store"
import "./model-panel.css"

type Model = {id:string;name:string;context:number}
type Provider = {id:string;name:string;preferred:string;models:Model[];configured:boolean;custom:boolean}
type Profile = {provider:string;model:string;providers:Provider[]}
type Result = {ok:boolean;data?:Profile & {ms?:number}}
type Request = {type:string;provider?:string;model?:string;secret?:string}
import { logos } from "./provider-icons"
import { Command, CommandInput, CommandItem, CommandList, CommandEmpty } from "@/components/ui/command"
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog"

function Mark({id}:{id:string}){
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

export function ModelPanel(){
  const {phone,phoneVoice}=useRealtimeStore()
  const enabled=!mobile||!!(phone?.cloud&&phoneVoice)
  const [profile,setProfile]=useState<Profile>()
  const [id,select]=useState("")
  const [model,setModel]=useState("")
  const [picker,pick]=useState<"provider"|"model"|null>(null)
  const [query,search]=useState("")
  const [secret,enter]=useState("")
  const [visible,reveal]=useState(false)
  const [working,wait]=useState("")
  const [message,show]=useState("")
  const [failed,fail]=useState(false)
  const [confirm,ask]=useState(false)
  const provider=profile?.providers.find(p=>p.id===id)
  const current=provider?.models.find(m=>m.id===model)
  const changed=id!==profile?.provider||model!==profile?.model||!!secret
  const valid=!!current&&(!!secret.trim()||provider?.configured)
  function reset(){show("");fail(false);ask(false);search("");pick(null);reveal(false)}
  async function run(type:string){
    wait(type);reset()
    try{
      const result=await request({type,provider:id,model,secret:["test","apply"].includes(type)?secret.trim():undefined})
      if(!result.ok||!result.data)throw Error()
      if(type==="test"){show("连接正常 · "+result.data.ms+" ms");return}
      setProfile(result.data);select(result.data.provider);setModel(result.data.model);enter("")
      if(type==="apply")show(mobile?"已启用，下次随身对话生效":"已保存，重启桌面语音服务后生效")
      if(type==="remove")show("已移除自填密钥")
    }catch{
      fail(true)
      show(type==="models"?"模型目录暂不可用":"未能完成操作，请检查密钥、模型权限与网络")
    }finally{wait("")}
  }
  useEffect(()=>{if(enabled)void run("models");else {enter("");setProfile(undefined)}},[enabled])
  const title=mobile?"随身对话":"桌面对话"
  if(!enabled)return <div className="model-hub"><h3>{title}</h3><p>请在设备中心勾选随身模式和语音权限，完成配对后即可选择模型。</p></div>
  if(!provider||!profile)return <div className="model-hub"><p>{message||"正在读取模型目录…"}</p>{failed&&<button onClick={()=>run("models")}>重试</button>}</div>
  const options=picker==="model"?provider.models:profile.providers
  const matches=options.filter(o=>(o.name+" "+o.id).toLowerCase().includes(query.toLowerCase().trim()))
  return <section className="model-hub">
    <header><h3>{title}</h3><span>{mobile?"VPS":"本机"} · Pi AI</span></header>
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
                  if(item.id!==id){select(item.id);setModel(item.id===profile.provider?profile.model:item.preferred);enter("")}
                }else setModel(item.id)
                reset()
              }}>
              <Mark id={"preferred" in item?item.id:id}/>
              <span className="provider-label">{item.name}<small>{"preferred" in item?(item.configured?"已配置":"需要密钥"):item.id}</small></span>
            </CommandItem>)}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
    <>      <fieldset disabled={!!working}>
        <button className="model-row" onClick={()=>pick("provider")}><Mark id={id}/>
          <span><small>提供商</small>{provider.name}</span><ChevronRight/></button>
        <button className="model-row" onClick={()=>pick("model")}>
          <span><small>模型{current?.context?" · "+new Intl.NumberFormat("en",{notation:"compact"}).format(current.context)+" 上下文":""}</small>{current?.name||model}</span><ChevronRight/></button>
        <div className="model-secret"><KeyRound/><input type={visible?"text":"password"} aria-label="API 密钥" autoComplete="off" spellCheck={false}
           placeholder={provider.configured?"已配置密钥 · 粘贴替换":"粘贴 API 密钥"} maxLength={512} value={secret}
           onChange={e=>{enter(e.target.value);show("");fail(false);ask(false)}}/>
          {secret&&<button aria-label={visible?"隐藏密钥":"显示密钥"} onClick={()=>reveal(!visible)}>{visible?<EyeOff/>:<Eye/>}</button>}</div>
      </fieldset>
      <p><ShieldCheck/>{mobile?"密钥保存在你的 VPS。随身文字与手机离线识别的文本使用此模型。":"密钥由 Windows 加密保存。"}验证可能产生费用。</p>
      {mobile&&changed&&<p>切换后清空随身对话上下文。已授权的随身记忆将提供给新模型。</p>}
      <div className="model-actions">
        <button disabled={!valid||!!working} onClick={()=>run("test")}>{working==="test"?<LoaderCircle className="animate-spin"/>:null}测试连接</button>
        <button disabled={!valid||!changed||!!working} onClick={()=>run("apply")}>{working==="apply"?<LoaderCircle className="animate-spin"/>:null}{changed?"验证并启用":"正在使用"}</button>
      </div>
      {message&&<output data-error={failed}>{message}</output>}
      {provider.custom&&<button className="model-forget" disabled={!!working} onClick={()=>confirm?run("remove"):ask(true)}>{confirm?"再次点击确认移除":"移除自填密钥"}</button>}
    </>
    {mobile&&<p>语音 · {!phone?.portable||phone.pcSpeech?"电脑实时语音在线，使用电脑端设置":"手机本地识别与朗读 · 连续对话和语音打断"}</p>}
  </section>
}
