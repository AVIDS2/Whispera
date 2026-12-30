import {useState,useEffect,useRef} from "react"
import {AlarmClock,ArrowRight,ChevronDown,Radio,ScanText,RefreshCw,Check,Trash2,Pause,Play,Link2} from "lucide-react"
import {mobile,native} from "@/lib/realtime-store"
import {call} from "./workbench"
import "./life.css"

type RecordItem={id:string,body:string,source:string,stamp:number,expr:string,state:string,status:string,due:number,name:string}
type Options={folder?:string,watching?:boolean,browserKey?:string,apps?:string,browser?:boolean,clipboard?:boolean,return?:boolean,silent?:boolean,browserError?:string,feedStatus?:string,feeds?:Record<string,string|boolean>}
type Snapshot={prefs:{muted:number,model:number,edge:boolean},events:RecordItem[],plans:RecordItem[],alerts?:RecordItem[],history:RecordItem[],options?:Options,documents?:RecordItem[],relay?:boolean,
links:{a:string,b:string,words:string[]}[],text?:string,hits?:{name:string,page:number,excerpt:string}[],error?:string,cancelled?:boolean}
const clock=(t:number)=>new Date(t*1000).toLocaleString("zh-CN",{timeZone:"Asia/Shanghai",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false})
const source:Record<string,string>={share:"分享",window:"应用",app:"应用",screen:"屏幕",clipboard:"剪贴板",file:"文件",browser:"浏览器",notice:"通知",calendar:"日历",contact:"联系人",location:"位置",temperature:"温度",humidity:"湿度",button:"按钮",person:"人体",motion:"活动",return:"回到电脑",mail:"邮件",rss:"订阅",github:"GitHub",weather:"天气",paper:"论文",task:"任务",build:"构建",upload:"上传",voice:"朗读节奏"}
const examples=["D 08:00|摘要 今日安排","W 1 09:00|准备组会","M 1 12:00|整理账单","E file=论文&return|继续写作"]
const status:Record<string,string>={confirm:"待确认",paused:"已暂停",done:"已结束",on:"进行中",pending:"等待投递",failed:"失败",sent:"已入提醒箱"}

export function LifePanel({device,paired,board}:{board?:boolean;device?:string;paired:boolean}){
  const [cloud,scope]=useState(mobile)
  const [data,set]=useState<Snapshot>()
  const [tab,select]=useState("计划")
  const [spec,plan]=useState("")
  const [text,edit]=useState("")
  const [repeat,setRepeat]=useState("D")
  const [at,time]=useState("08:00")
  const [date,day]=useState("")
  const [title,name]=useState("")
  const [q,query]=useState("")
  const [msg,say]=useState("")
  const [busy,spin]=useState(false)
  const [erase,confirm]=useState(false)
  const [opts,configure]=useState<Options>({})
  const [feed,feeds]=useState<Record<string,string|boolean>>({})
  const [hits,results]=useState<Snapshot["hits"]>()
  const seq=useRef(0)
  async function run(op:string,args:Record<string,unknown>={}){
    const request={op,...args}
    const current=++seq.current
    spin(true);say("")
    try{
      const value=await call({op:cloud?"drive":"personal",action:"life",device,nonce:crypto.randomUUID(),request}) as unknown as Snapshot
      if(current!==seq.current||value?.cancelled)return
      if(!value||value.error){say(value?.error||"连接失败");return}
      if(value.hits){results(value.hits);return}
      if(value.text!==undefined){edit(value.text.slice(0,420));select("时间线");say(value.text?"请核对识别结果后保存":"没有可读文字");return}
      if(!value.prefs){say("请更新网关和随身服务");return}
      set(value)
      if(value.options){configure(value.options);feeds(value.options.feeds||{})}
      if(op==="add"){plan("");name("")}
      if(op==="event")edit("")
      if(op==="clear"){confirm(false);results(undefined)}
      if(op!=="list")say("已更新")
    }catch{if(current===seq.current)say("未完成，请检查服务")}
    finally{if(current===seq.current)spin(false)}
  }
  useEffect(()=>{set(undefined);edit("");results(undefined);confirm(false);void run("list");return()=>{seq.current++}},[device,cloud])
  const tabs=cloud?["计划","时间线","来源"]:["计划","时间线","资料","来源"]
  const prefs=data?.prefs
  function toggle(name:"model"|"muted"){if(prefs)void run("settings",{model:!!prefs.model,muted:!!prefs.muted,[name]:!prefs[name]})}
  return <div className="life">
    <div className="life-title"><Radio/><strong>情境与计划</strong>
      {!mobile&&paired&&<button disabled={busy} onClick={()=>{select("计划");scope(!cloud)}}>{cloud?"随身端":"本机"} <ArrowRight/></button>}
      <button aria-label="刷新情境" disabled={busy} onClick={()=>run("list")}><RefreshCw className={busy?"tc-spin":""}/></button></div>
    <div className="life-tabs">{tabs.map(t=><button key={t} aria-pressed={tab===t} onClick={()=>{select(t);say("");confirm(false)}}>{t}</button>)}</div>
    <div role="status">{busy?"正在处理…":msg}</div>
    {data&&prefs&&<fieldset key={tab} disabled={busy}>
    {tab==="计划"&&<>
      <p>{cloud?"由随身服务调度，设备重新连接后可接收。":"电脑本机 · 运行桌面端时检查，到期后补发。"} 北京时间</p>
      <div className="life-ex">{examples.map(s=><button key={s} onClick={()=>plan(s)}>{s.split("|")[1]}</button>)}</div>
      <details className="life-create"><summary>添加定时提醒 <ChevronDown/></summary>
        <form className="life-schedule" onSubmit={e=>{e.preventDefault();void run("add",{spec:(repeat==="A"?"A "+date:repeat)+" "+at+"|"+title})}}>
          <input required value={title} onChange={e=>name(e.target.value)} placeholder="提醒我做什么" aria-label="提醒内容" maxLength={130}/>
          <div className="life-tools"><select aria-label="周期" value={repeat} onChange={e=>setRepeat(e.target.value)}>
            <option value="A">仅一次</option><option value="D">每天</option>
            {Array.from("一二三四五六日",(d,i)=><option key={d} value={"W "+(i+1)}>每周{d}</option>)}
            {Array.from({length:31},(_,i)=><option key={i} value={"M "+(i+1)}>每月 {i+1} 日</option>)}</select>
          {repeat==="A"&&<input aria-label="日期" type="date" required value={date} onChange={e=>day(e.target.value)}/>}
          <input aria-label="时间" type="time" required value={at} onChange={e=>time(e.target.value)}/>
          <button disabled={!title.trim()}><Check/>保存</button></div>
        </form>
      </details>
      <form onSubmit={e=>{e.preventDefault();void run("add",{spec})}}><input maxLength={180} value={spec} onChange={e=>plan(e.target.value)} aria-label="计划表达式" placeholder="D 08:00|晨间提醒"/><button disabled={!spec.trim()}><AlarmClock/>启用</button></form>
      <details><summary>单次、周期和条件写法 <ChevronDown/></summary><p>A 2027-05-01 08:30|交稿<br/>D 每天，W 1 周一，M 1 每月一日。月中没有指定日期时跳过。<br/>E notice=导师&amp;return|检查导师消息<br/>同一小时内的新增事件全部命中才触发。摘要加空格开头可带上近期记录。支持来源 {Object.keys(source).filter(k=>k!=="voice").join("、")}。</p></details>
      {data.plans.map(p=><article key={p.id}><strong>{p.body}</strong><p>{p.expr} · {status[p.state]} {p.due&&p.state==="on"?clock(p.due):""}</p>
        <div className="life-tools">{p.state!=="done"&&<button onClick={()=>run(p.state==="on"?"pause":"resume",{id:p.id})}>{p.state==="on"?<Pause/>:<Play/>}{p.state==="on"?"暂停":p.state==="confirm"?"确认启用":"恢复"}</button>}<button onClick={()=>run("cancel",{id:p.id})}><Trash2/>取消</button></div></article>)}
      <label><input type="checkbox" checked={!!prefs.muted} onChange={()=>toggle("muted")}/> 暂停计划投递</label>
      <details><summary>执行与提醒记录 <ChevronDown/></summary>{[...data.history,...(data.alerts||[])].slice(0,12).map((r,i)=><p key={i}>{clock(r.stamp)} · {status[r.status]||"本机提醒"} · {r.body}</p>)}</details>
    </>}
    {tab==="时间线"&&<>
      <p>{cloud?"随身服务":"本机"} · 最近 7 天，最多保留 300 条，显示最新 20 条。</p>
      <textarea aria-label="补充情境" value={text} onChange={e=>edit(e.target.value)} maxLength={420} placeholder="记录一条线索，或核对屏幕识别结果"/>
      <div className="life-tools"><button onClick={()=>run("event",{source:"share",body:text})} disabled={!text.trim()}>添加线索</button>
        {!cloud&&<button onClick={()=>run("screen")}><ScanText/>单次识屏</button>}</div>
      {data.events.map(e=><article key={e.id}><p>{source[e.source]||e.source} · {clock(e.stamp)}</p>{e.body}
        {data.links.filter(l=>l.a===e.id).slice(0,2).map(l=><p key={l.b}><Link2/> 关联 {source[data.events.find(x=>x.id===l.b)?.source||""]} · {l.words.join(" / ")}</p>)}</article>)}
      <button onClick={()=>erase?run("clear"):confirm(true)}>{erase?"确认清空记录、索引与相关对话缓存":"清空情境与索引"}</button>
    </>}
    {tab==="资料"&&!cloud&&<>
      <p>本机中文向量检索 · 图片与扫描 PDF 可用 OCR。首次读取耗时较长。每份 8 MB，最多 30 份。</p>
      <button onClick={()=>run("index")}><ScanText/>添加资料</button>
      <form onSubmit={e=>{e.preventDefault();void run("semantic",{q})}}><input value={q} onChange={e=>{query(e.target.value);results(undefined)}} placeholder="输入问题或意思相近的词"/><button disabled={!q.trim()}>检索</button></form>
      {hits?.map((h,i)=><article key={i}><p>{h.name} · 第 {h.page} 页</p>{h.excerpt}</article>)}
      {data.documents?.map(d=><p key={d.id}>{d.name} <button aria-label={"删除索引 "+d.name} onClick={()=>{results(undefined);run("removeDoc",{id:d.id})}}><Trash2/></button></p>)}
    </>}
    {tab==="来源"&&<>
      <label><input type="checkbox" checked={!!prefs.model} onChange={()=>toggle("model")}/> 允许对话模型检索此处数据</label>
        {cloud&&<><p>关闭检索或清空时间线时，同时清除云端对话上下文。已发送给模型的内容无法收回。</p>{board&&<label><input type="checkbox" checked={!!prefs.edge} onChange={()=>run("edge",{enabled:!prefs.edge})}/> 接收已启用的开发板传感摘要</label>}</>}
      <p>查询到的片段会发送到所选模型。敏感过滤有遗漏风险。</p>
      {mobile&&<div className="life-ex">{["notice","calendar","contact","location","app","screen","voice"].map(k=><button key={k} onClick={()=>native("inputs",k)}>{source[k]}</button>)}</div>}
      {!cloud&&<>
        <p>默认仅本机。剪贴板可能含敏感数据。只记录白名单应用名，不记录窗口标题。</p>
        <input aria-label="进程名" placeholder="应用白名单，如 Code.exe,WINWORD.EXE" value={opts.apps||""} onChange={e=>configure({...opts,apps:e.target.value})}/>
        {(["return","clipboard","browser","silent"] as const).map((k,i)=><label key={k}><input type="checkbox" checked={!!opts[k]} onChange={e=>configure({...opts,[k]:e.target.checked})}/>{["空闲后回到电脑","白名单应用的短文本剪贴板","浏览器扩展接收","本机通知静音"][i]}</label>)}
        <div className="life-tools"><button onClick={()=>run("sources",opts)}><Check/>保存来源</button><button onClick={()=>run("sources",{...opts,pick:!opts.folder,remove:!!opts.folder})}>{opts.folder?"停止关注 "+opts.folder:"关注文件夹"}</button></div>
        {opts.browserKey&&<details><summary>连接浏览器</summary><p>{opts.browserError||"仅在自己的扩展内粘贴，关闭后失效"}</p><input type="password" readOnly value={opts.browserKey} onFocus={e=>e.target.select()}/></details>}
        {(paired||data.relay)&&<button onClick={()=>run("relay",{enabled:!data.relay})}>{data.relay?"停止同步新增记录":"同步此后新增的记录至配对的随身服务"}</button>}
        <details><summary>联网来源 · 每 30 分钟 <ChevronDown/></summary>
        {["github","weather","rss","paper"].map((k,i)=><input key={k} aria-label={k} value={String(feed[k]||"")} onChange={e=>feeds({...feed,[k]:e.target.value})} placeholder={["GitHub 公开仓库 owner/repo","天气 纬度,经度","公开 HTTPS RSS / Atom 地址","arXiv 论文关键词"][i]}/>)}
        <label><input type="checkbox" checked={!!feed.mail} onChange={e=>feeds({...feed,mail:e.target.checked})}/> 未读邮件标题 · 需配置 IMAP</label>
        <button onClick={()=>run("feeds",{options:feed})}>保存并检查</button><p>{opts.feedStatus}</p></details>
      </>}
    </>}
    </fieldset>}
  </div>
}
