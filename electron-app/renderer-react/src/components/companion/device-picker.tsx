import {useEffect,useRef,useState} from "react"
import {Plus,RefreshCw,Smartphone,Server,Cpu,Monitor,X} from "lucide-react"
import "./device-picker.css"
type Device={name:string;id:string;online:boolean;kind:string;diskMiB:number;memoryMiB:number;time:number}
const types=[["computer","电脑",Monitor],["board","开发板",Cpu],["server","服务器",Server]] as const
const size=(n:number)=>n<1024?n+" MiB":(n/1024).toFixed(1)+" GiB"
export function DevicePicker({ask}:{ask:()=>void}){
 const [list,set]=useState<Device[]>([])
 const [kind,pick]=useState("")
 const [error,fail]=useState("")
 const [busy,lock]=useState(false)
 const [remove,confirm]=useState("")
 const pending=useRef(false)
 async function request(action="read",data:Record<string,unknown>={}){
  if(pending.current)return
  pending.current=true;lock(true)
  try{
   const result=await window.desktopApp?.kernel?.({op:"equipment",action,...data}) as unknown as Device[]
   if(!Array.isArray(result))throw Error("无法读取设备，请重新打开栖络。")
   set(result);fail("")
   if(action!=="read"){pick("");confirm("")}
  }catch(e){fail(String(e).split("Error: ").at(-1)||"无法连接")}
  finally{lock(false);pending.current=false}
 }
 useEffect(()=>{void request();const t=setInterval(()=>{if(!document.hidden&&!document.querySelector(".qdev .pick"))void request()},30000);return()=>clearInterval(t)},[])
 const best=list.filter(d=>d.online).sort((a,b)=>b.diskMiB-a.diskMiB)
 return <section className="qdev">
  <header><strong>我的设备</strong><button aria-label="刷新资源" disabled={busy} onClick={()=>void request()}><RefreshCw size={16}/></button>
  <button className="add" disabled={busy} onClick={()=>{pick(kind?"":"choose");fail("")}}>{kind?<X/>:<Plus/>}{kind?"取消":"添加设备"}</button></header>
  {kind&&<div className="pick">
    <div><button disabled={busy} onClick={()=>{void window.desktopApp?.phoneOpen?.().catch(()=>fail("请在存储设置安装手机连接组件"))}}><Smartphone/>手机扫码</button>
    {types.map(([id,title,Icon])=><button key={id} disabled={busy} aria-pressed={id===kind} onClick={()=>pick(id)}><Icon/>{title}</button>)}</div>
    {kind!=="choose"&&<form onSubmit={e=>{e.preventDefault();void request("add",{kind,...Object.fromEntries(new FormData(e.currentTarget))})}}>
      <p>连接已信任的 Linux 终端。使用电脑现有的 SSH 密钥，仅查询磁盘和内存，允许助手按需读取。</p>
      <input name="name" required placeholder="设备名称" aria-label="设备名称" maxLength={30}/>
      <input name="host" required placeholder="主机名或 IPv4" aria-label="主机"/>
      <input name="user" required placeholder="SSH 用户" aria-label="SSH 用户"/>
      <input name="port" type="number" required min="1" max="65535" defaultValue="22" aria-label="SSH 端口"/>
      <label style={{gridColumn:"1/-1",fontSize:13}}><input type="checkbox" name="direct"/> 使用无线或有线网卡直连</label>
      <button className="add" disabled={busy}>{busy?"正在验证…":"验证并添加"}</button>
    </form>}
  </div>}
  {error&&<p role="alert">{error}</p>}
  {list.map(d=>{const Icon=types.find(t=>t[0]===d.kind)?.[2]||Monitor
   return <div className="reading" key={d.id}><Icon/><div><strong>{d.name}</strong>
   <small>{d.online?"可用内存 "+size(d.memoryMiB)+" · 磁盘剩余 "+size(d.diskMiB):"离线 · 请检查网络或密钥"}</small></div>
   {d.online&&<time>{new Date(d.time).toLocaleTimeString()}</time>}
   {d.id!=="local"&&<button disabled={busy} aria-label={"移除"+d.name} onClick={()=>remove===d.id?void request("remove",{id:d.id}):confirm(d.id)}>{remove===d.id?"确认移除":<X/>}</button>}</div>})}
  {best.length>1&&<p>当前 {best.length} 台可用设备中，{best[0].name} 的磁盘余量最大，剩余 {size(best[0].diskMiB)}。</p>}
  {list.length>1&&<button className="add" onClick={ask}>在对话中比较设备</button>}
 </section>
}
