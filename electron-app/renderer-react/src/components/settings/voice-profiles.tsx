import {useEffect,useState} from "react"
import {Cloud,AudioLines,Monitor,Download,LoaderCircle} from "lucide-react"
import {realtimeStore,type StorageInfo} from "@/lib/realtime-store"
import "./voice-profiles.css"

type Details=StorageInfo & {runtime:boolean;turn:boolean;moss:boolean;profile:string;missing:string[]}
const profiles=[
  {id:"cloud",label:"轻量云端",icon:Cloud,description:"语音识别和合成使用下方 API。本机检测说话、回声与插话，不加载大模型。"},
  {id:"balanced",label:"均衡",icon:AudioLines,description:"沿用云端语音。连续对话时启用本地 89M 话轮模型，辅助区分附和和打断。"},
  {id:"local",label:"本地语音",icon:Monitor,description:"在电脑上识别和合成，保留已下载的音色。对话文本仍交给所选对话模型。"}
]
export function VoiceProfiles(){
  const [info,set]=useState<Details>()
  const [error,fail]=useState("")
  const [busy,wait]=useState(false)
  async function run(op:string){
    wait(true)
    try{
      const data=await realtimeStore.voiceProfile(op) as Details|undefined
      if(data){set(data);fail(data.result==="error"?"下载未完成，请检查网络和磁盘后重试。":"")}
    }catch(e){
      const reason=String(e).split("Error: ").at(-1)||""
      fail(/^[一-龥]/.test(reason)?reason:"切换失败，请稍后重试。")
    }finally{wait(false)}
  }
  useEffect(()=>{
    const reload=()=>void run("read")
    reload();window.addEventListener("qilo:voice-config",reload)
    return()=>window.removeEventListener("qilo:voice-config",reload)
  },[])
  useEffect(()=>{
    if(info?.job&&!busy){
      const timer=setTimeout(()=>void run("read"),1500)
      return()=>clearTimeout(timer)
    }
  },[info,busy])
  if(!info?.profile)return error?<p role="alert">{error}</p>:null
  const active=profiles.find(p=>p.id===info.profile)
  const local=active?.id==="local"
  const install=!local&&!info.runtime?"cloud":local&&!info.voice?"voice":active?.id==="balanced"&&!info.turn?"turn":""
  const download=(id:string,label:string)=><button className="vp-get" disabled={busy||!!info.job||!!info.pending}
    onClick={()=>void run(id)}><Download size={15}/>{label}</button>
  return <section className="vp">
    <div className="api-section">运行模式</div>
    <div role="group" aria-label="运行模式" className="vp-options">
      {profiles.map(({id,label,icon:Icon})=><button type="button" key={id} aria-pressed={info.profile===id}
        disabled={busy||!!info.job} onClick={()=>{if(id!==info.profile)void run("mode:"+id)}}><Icon size={18}/>{label}</button>)}
    </div>
    <p>{active?.description||"沿用旧版的独立语音设置。选择新模式后切换，已保存的密钥不变。"}</p>
    {info.job?<p role="status"><LoaderCircle size={15} className="spin-icon"/>正在安装，请保持联网</p>:<>
      {info.pending&&<p>存储迁移完成后可下载组件。</p>}
      {install&&download(install,install==="cloud"?"安装语音运行组件":install==="voice"?"下载本地识别和合成模型":"下载智能话轮模型")}
      {local&&info.voice&&!info.moss&&download("moss","选装 MOSS 和智能话轮模型")}
      {local&&info.voice&&!info.turn&&download("turn","只下载智能话轮模型")}
      {info.missing?.length>0&&<p role="status">还需配置 {info.missing.join("、")}。文字对话可直接使用。</p>}
    </>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
