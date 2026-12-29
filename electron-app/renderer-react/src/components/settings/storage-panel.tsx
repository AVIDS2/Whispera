import {useState,useEffect} from "react"
import {Database,FolderOpen,HardDrive,Smartphone,Mic,Check,Download,LoaderCircle} from "lucide-react"
import type { StorageInfo } from "@/lib/realtime-store"
import "./storage.css"

const stages:Record<string,string>={packages:"安装运行环境",mobile:"安装手机连接服务",memory:"下载记忆与文字识别组件",voice:"下载语音模型",check:"验证语音模型"}
export function StoragePanel(){
  const [data,setData]=useState<StorageInfo>()
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState("")
  async function action(op:string){
    if(busy)return
    setBusy(true)
    try{
      const value=await window.desktopApp?.components?.(op)
      if(!value)throw Error("请在电脑客户端打开")
      setData(value);setError("")
    }catch(e){
      const reason=String(e).split("Error: ").at(-1)||""
      setError(/^[\u4e00-\u9fa5]/.test(reason)?reason:"操作未完成，请检查磁盘空间、目录权限和网络。")
    }finally{setBusy(false)}
  }
  useEffect(()=>{void action("read")},[])
  useEffect(()=>{
    if(!data?.job||busy)return
    const id=setTimeout(()=>void action("read"),1300)
    return ()=>clearTimeout(id)
  },[data,busy])
  return <div className="q-storage">
    <h3>存储位置</h3>
    {data&&<>
      <section>
        <div className="qs-row"><span><HardDrive/></span><div><strong>个人数据</strong><p>{data.active}</p></div></div>
        <div className="qs-buttons">
          <button onClick={()=>action("open")}><FolderOpen/>打开目录</button>
          <button disabled={busy||!!data.job||data.external} onClick={()=>action(data.pending?"cancel":"choose")}>{data.pending?"取消更改":"更改位置"}</button>
        </div>
      </section>
      <p>会话、长期记忆、基础语音模型和后续下载缓存。程序、密钥及运行环境留在安装目录。</p>
      {data.external&&<p>数据位置已由外部配置指定。</p>}
      {data.pending&&<aside>已选 {data.pending}。重启电脑后打开栖络，复制校验成功后自动切换。原文件会保留。</aside>}
      {data.failed&&<aside>复制未完成，仍在使用原目录。请检查磁盘空间并重新选择空目录。</aside>}
      {data.backup&&<p>上次迁移的原文件保留在 {data.backup}</p>}
      <details><summary>程序安装目录</summary><p>{data.installation}</p></details>
      <h3>可选组件</h3>
      <section>
        {(["voice","memory","mobile"] as const).map(k=>{
          const active=k===data.job
          return <div className="qs-row" key={k}>
            <span>{k==="voice"?<Mic/>:k==="mobile"?<Smartphone/>:<Database/>}</span>
            <div><strong>{k==="voice"?"本地语音":k==="mobile"?"手机连接":"本地记忆与文字识别"}</strong>
            <p>{k==="voice"?"语音转写、朗读与连续对话":k==="mobile"?"扫码配对与多端设备管理":"长期记忆检索和文档识别"}</p></div>
            {data[k]?<small><Check/>已安装</small>:<button disabled={busy||!!data.job||!!data.pending} onClick={()=>action(k)}>
            {active?<LoaderCircle className="spin-icon"/>:<Download/>}{active?"安装中":"下载"}</button>}
          </div>
        })}
      </section>
      <p role="status">{data.job?(stages[data.stage]||data.stage.replace("bytes:","正在下载 "))+"…":data.result==="done"?"安装完成。重启电脑后生效。":data.result==="error"?"安装失败，请检查网络和可用空间后重试。":"文字聊天无需下载以上组件。安装期间请保持联网，不要退出栖络。"}</p>
    </>}
    {error&&<aside role="alert">{error}</aside>}
    {!data&&!error&&<p>正在读取本机配置…</p>}
  </div>
}
