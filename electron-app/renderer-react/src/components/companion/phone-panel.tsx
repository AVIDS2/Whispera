import {TaskCenter} from "./task-center"
import {useEffect,useState} from "react"
import {QrCode, Cloud, Smartphone, Monitor, Cpu, Server} from "lucide-react"
import {native,phoneSend,useRealtimeStore} from "@/lib/realtime-store"

export function PhonePanel(){
  const {phone:s,mobileLabel:label,phoneVoice,serviceReady}=useRealtimeStore()
  const [code,setCode]=useState("")
  const [note,setNote]=useState("")
  const [confirm,setConfirm]=useState(false)
  const [sent,setSent]=useState(false)
  const [tab,setTab]=useState("设备")
  useEffect(()=>{
    const visit=(e:Event)=>setTab((e as CustomEvent<string>).detail)
    window.addEventListener("jarvis-visit",visit)
    return ()=>window.removeEventListener("jarvis-visit",visit)
  },[])
  const e=s?.environment
  const unpaired=label==="连接手机"
  const [guide,setGuide]=useState<"portable"|"lan">("portable")
  useEffect(()=>{setConfirm(false);setTab("设备");setCode("");setNote("")},[serviceReady])
  if(!serviceReady||!s)return <div className="phone-page setup-phone">
    {unpaired?<><h2>连接你的设备</h2>
      <p>先在电脑端点击「连接手机」，选择连接方式并生成二维码。</p>
      <div className="pair-guides" role="group" aria-label="连接方式说明">
        <button aria-pressed={guide==="portable"} onClick={()=>setGuide("portable")}><Cloud/>随身模式</button>
        <button aria-pressed={guide==="lan"} onClick={()=>setGuide("lan")}><Monitor/>同一 Wi-Fi</button>
      </div>
      <p>{guide==="portable"?"扫随身码后，电脑关机也能对话。需要电脑端已接入随身服务并授权对话。":"手机与电脑连接同一 Wi-Fi，扫描直连码。使用时保持电脑在线。"}</p>
      <button className="phone-primary" onClick={()=>native("scan")}><QrCode/> 扫码配对</button>
      <small>连接方式和权限由电脑生成的二维码决定。</small>
      <details><summary>使用连接串配对</summary>
        <input aria-label="连接串" enterKeyHint="go" onKeyDown={e=>{if(e.key==="Enter"&&code.trim()){native("pair",code.trim());setCode("")}}} type="password" placeholder="粘贴二维码下方的连接串" autoComplete="off" value={code} onChange={x=>setCode(x.target.value)}/>
        <button className="phone-primary" disabled={!code.trim()} onClick={()=>{native("pair",code.trim());setCode("")}}>连接设备</button>
      </details>
    </>:<>
      <h2>{label||"检查连接中…"}</h2>
      <p>{label==="配对未完成"?"正在自动重试。请确认电脑在线，二维码在五分钟内有效。如已过期，请重新生成。":"请确认网络可用。直连时需要电脑在线，随身模式需要能访问随身服务。"}</p>
      <button className="phone-primary" onClick={()=>native("retry")}>{label==="已暂停"?"恢复连接":"重新连接"}</button>
      <button onClick={()=>confirm||label==="配对未完成"?native("reset"):setConfirm(true)}>{confirm?"确认清除并重新配对":"重新扫码配对"}</button>
      {confirm&&<p>清除手机上的配对后，请在原电脑撤销旧授权。</p>}
    </>}
  </div>
  const tabs=s.lan?["设备"]:s.portable?["设备","实时","任务","工作台","插件","记忆"]:["设备","任务","记忆"]
  return <div className="phone-page">
    <div className="quick-tray">{tabs.map(x=><button key={x} aria-pressed={x===tab} onClick={()=>setTab(x)}>{x}{x==="任务"&&s.kernel?.jobs.some(j=>j.state==="confirm")?" •":""}</button>)}</div>
    {tab==="设备"&&<>
      <h2 className="pair-status">{s.portable?"随身模式":s.lan?"同一 Wi-Fi 直连":"远程连接"}<span>{phoneVoice?"对话已授权":"仅限任务"}</span></h2>
      {!!s.devices.length&&<div className="mesh-grid">{s.devices.map((d,i)=>{
        const Icon=/电脑|桌面|pc|Windows/i.test(d.name)?Monitor:/X3|开发板/i.test(d.name)?Cpu:/VPS|服务/i.test(d.name)?Server:Smartphone
        return <div key={i} data-online={d.online}><Icon/><strong>{d.name}</strong><span><i/>{d.online?"在线":"离线"}</span></div>
      })}</div>}
      {s.portable&&<div className="phone-services">
        <div><Cloud/>随身服务<span>{s.cloud?"已连接":"连接中…"}</span></div>
        <div>{s.pcSpeech?<Monitor/>:<Smartphone/>}实时语音<span>{s.pcSpeech?"电脑":"手机"}</span></div>
      </div>}
      {s.portable&&phoneVoice&&s.desktopVoice&&<button onClick={()=>native("pcSpeech",s.pcSpeech?"off":"on")}>{s.pcSpeech?"切回手机语音":"切换到电脑语音与工具"}</button>}
      {s.lan&&<p>{s.desktopVoice?"电脑语音可用":"正在等待电脑语音服务"}<br/>请保持电脑在线。切换随身模式需先解除配对，再扫描电脑生成的随身码。</p>}
      {!s.lan&&(!s.portable||s.board)&&<><p>X3 芯片 {e?.soc_c??"—"} °C　·　可用 {e?.free_mb??"—"} MiB</p>
      <p>ESP32-C3 {e?.c3?"在线":"未连接"}　·　{phoneVoice?"语音已授权":"仅授权任务"}</p></>}
      <button onClick={()=>native("pause")}>暂停连接</button>
      <button className="phone-unpair" onClick={()=>confirm?phoneSend("logout"):setConfirm(true)}>{confirm?"确认解除配对":"解除配对"}</button></>}
    {s.portable&&(tab==="实时"||tab==="任务"||tab==="插件"||tab==="工作台")&&<TaskCenter phone={s.kernel} page={tab} onTasks={()=>setTab("任务")}/>}
    {tab==="任务"&&(!s.portable||s.board)&&<details open={!s.portable}><summary>开发板测试</summary>
      <button className="phone-primary" disabled={s.portable&&!s.board} onClick={()=>phoneSend("sample")}>{s.portable&&!s.board?"等待 X3 上线":"运行统计测试"}</button>
      {!s.tasks.length&&<p>由电脑执行，X3 核验，VPS 确认摘要。</p>}
      {s.tasks.map((t,i)=><details key={i}><summary>{t.name} · {t.witnessed?"已回执":t.state==="done"?"已核验":"处理中"}</summary>
        <pre>{JSON.stringify(t.result,null,2)}</pre></details>)}</details>}
    {tab==="记忆"&&(e?.shared?<><input value={note} maxLength={240} placeholder={s.portable?"添加随身记忆":"添加一条共享记忆"} onChange={x=>{setNote(x.target.value);setSent(false)}}/>
      {[0,1].map(m=><button key={m} disabled={sent||!note.trim()} onClick={()=>{phoneSend("save",{text:note.trim(),minutes:m});setSent(true);setTimeout(()=>setSent(false),2000)}}>{m?"1 分钟后提醒":"保存"}</button>)}
      {s.alerts.map(x=><p key={x.id}>{x.text}<button onClick={()=>phoneSend("ack",{id:x.id})}>确认</button></p>)}
      {s.notes.map(x=><p key={x.id}>{x.source==="mem0"?"电脑 · ":""}{x.text}{x.mine&&<button onClick={()=>phoneSend("forget",{id:x.id,revision:x.revision})}>{x.source==="mem0"?"移除副本":"删除"}</button>}</p>)}</>:<p>请检查随身服务连接及配对时的记忆授权。</p>)}
  </div>
}
