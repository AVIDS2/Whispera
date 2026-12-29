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
  if(!serviceReady||!s)return <div className="phone-page">
    <strong>{label}</strong>
    <p>连接电脑所在的 Wi-Fi，打开电脑的「跨端设备 → 设备中心」，生成直连二维码。已有服务器也可以选择随身模式。</p>
    {label==="连接手机"?<>
      <button className="phone-primary" onClick={()=>native("scan")}><QrCode/> 扫描电脑二维码</button>
      <details><summary>手动配对</summary>
      <input type="password" placeholder="粘贴设备中心的连接串" autoComplete="off" value={code} onChange={x=>setCode(x.target.value)}/>
      <button onClick={()=>{native("pair",code);setCode("")}}>连接设备</button></details>
    </>:<><button onClick={()=>native("retry")}>重新连接</button><button onClick={()=>native("reset")}>清除本机配对</button><p>清除后请在电脑设备中心撤销旧授权。</p></>}
  </div>
  const tabs=s.lan?["设备"]:s.portable?["设备","任务","工作台","插件","记忆"]:["设备","任务","记忆"]
  return <div className="phone-page">
    <div className="quick-tray">{tabs.map(x=><button key={x} aria-pressed={x===tab} onClick={()=>setTab(x)}>{x}{x==="任务"&&s.kernel?.jobs.some(j=>j.state==="confirm")?" •":""}</button>)}</div>
    {tab==="设备"&&<>
      {!!s.devices.length&&<div className="mesh-grid">{s.devices.map((d,i)=>{
        const Icon=/电脑|桌面|pc/i.test(d.name)?Monitor:/X3|开发板/i.test(d.name)?Cpu:/VPS|服务/i.test(d.name)?Server:Smartphone
        return <div key={i} data-online={d.online}><Icon/><strong>{d.name}</strong><span><i/>{d.online?"在线":"离线"}</span></div>
      })}</div>}
      {s.portable&&<div className="phone-services">
        <div><Cloud/>随身服务<span>{s.cloud?"VPS 已连接":"连接中…"}</span></div>
        <div>{s.pcSpeech?<Monitor/>:<Smartphone/>}实时语音<span>{s.pcSpeech?"电脑":"手机"}</span></div>
      </div>}
      {s.portable&&phoneVoice&&s.desktopVoice&&<button onClick={()=>native("pcSpeech",s.pcSpeech?"off":"on")}>{s.pcSpeech?"切回手机语音":"切换到电脑语音与工具"}</button>}
      {s.lan&&<p>局域网直连 · {s.desktopVoice?"电脑语音可用":"正在等待电脑语音服务"}<br/>请保持电脑在线。可用文字和语音，随身服务需另外配对。</p>}
      {!s.lan&&(!s.portable||s.board)&&<><p>X3 芯片 {e?.soc_c??"—"} °C　·　可用 {e?.free_mb??"—"} MiB</p>
      <p>ESP32-C3 {e?.c3?"在线":"未连接"}　·　{phoneVoice?"语音已授权":"仅授权任务"}</p></>}
      <button onClick={()=>native("pause")}>暂停后台连接</button>
      <button className="phone-unpair" onClick={()=>confirm?phoneSend("logout"):setConfirm(true)}>{confirm?"确认解除配对":"解除配对"}</button></>}
    {s.portable&&(tab==="任务"||tab==="插件"||tab==="工作台")&&<TaskCenter phone={s.kernel} page={tab} onTasks={()=>setTab("任务")}/>}
    {tab==="任务"&&(!s.portable||s.board)&&<details open={!s.portable}><summary>更多 · X3 示例任务</summary>
      <button className="phone-primary" disabled={s.portable&&!s.board} onClick={()=>phoneSend("sample")}>{s.portable&&!s.board?"等待 X3 上线":"提交示例统计"}</button>
      {!s.tasks.length&&<p>由电脑执行，X3 核验，VPS 确认摘要。</p>}
      {s.tasks.map((t,i)=><details key={i}><summary>{t.name} · {t.witnessed?"已回执":t.state==="done"?"已核验":"处理中"}</summary>
        <pre>{JSON.stringify(t.result,null,2)}</pre></details>)}</details>}
    {tab==="记忆"&&(e?.shared?<><input value={note} maxLength={240} placeholder={s.portable?"添加随身记忆":"添加一条共享记忆"} onChange={x=>{setNote(x.target.value);setSent(false)}}/>
      {[0,1].map(m=><button key={m} disabled={sent||!note.trim()} onClick={()=>{phoneSend("save",{text:note.trim(),minutes:m});setSent(true);setTimeout(()=>setSent(false),2000)}}>{m?"1 分钟后提醒":"保存"}</button>)}
      {s.alerts.map(x=><p key={x.id}>{x.text}<button onClick={()=>phoneSend("ack",{id:x.id})}>确认</button></p>)}
      {s.notes.map(x=><p key={x.id}>{x.source==="mem0"?"电脑 · ":""}{x.text}{x.mine&&<button onClick={()=>phoneSend("forget",{id:x.id,revision:x.revision})}>{x.source==="mem0"?"移除副本":"删除"}</button>}</p>)}</>:<p>请检查随身服务连接及配对时的记忆授权。</p>)}
  </div>
}
