import { InputGroup, InputGroupAddon, InputGroupTextarea, InputGroupButton } from "@/components/ui/input-group"
import {IslandActivity} from "./island-activity"
import "./companion-panels.css"
import "./island.css"
import { Fragment, useState, useRef, useEffect } from "react"
import {
  HardDrive, PanelsTopLeft, QrCode, CalendarDays, ListChecks, FolderSearch, Mic, MicOff, ArrowUp, ArrowDown, Settings2, MessageCircle, Sparkles,
  AudioLines, MessagesSquare, Moon, Sun, X, Plus, Network, ChevronUp, ChevronRight,
  Minus, Maximize2, Square, LoaderCircle, History, MousePointer2, Headphones,
} from "lucide-react"
import { Switch } from "@/components/ui/switch"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { JarvisLogo } from "@/components/ui/jarvis-logo"
import { CharacterSettingsPanel, type CharacterAction, type CharacterSettings } from "@/components/character/character-settings"
import { ModelPanel } from "@/components/settings/model-panel"
import { desktop, engines, modes, type SpeechSettings } from "@/components/settings/runtime-settings"
import { VolumeControl } from "@/components/settings/audio-controls"
import {StoragePanel} from "@/components/settings/storage-panel"
import { SessionPanel } from "@/components/settings/session-panel"
import { ChatBubble } from "@/components/chat/chat-bubble"
import { GrokCharacterHost } from "@/components/character/grok-character-host"
import { MeshPanel, useMesh } from "./mesh-island"
import { Illustration } from "@/components/settings/api-controls"
import "./expressive.css"
import { Workspace } from "./workspace"
import { PhonePanel } from "./phone-panel"
import { mobile, native, realtimeStore, type RuntimeState } from "@/lib/realtime-store"

type CompanionViewProps = {
  runtime: RuntimeState
  characterSettings: CharacterSettings
  theme: "light" | "dark"
  statusLabel: string
  onThemeChange: (theme: "light" | "dark") => void
  onUpdateCharacterSettings: (settings: Partial<CharacterSettings>) => void
  onTriggerCharacterAction: (action: CharacterAction) => void
}

type Panel = "chat" | "devices" | "quick"
type Page = "character" | "runtime" | "sessions" | "storage"
const titles = { chat: "对话", devices: "跨端设备", quick: "快捷控制" }
const links = [
  ["character", "角色", Sparkles], ["runtime", "模型与语音", AudioLines], ["sessions", "会话", MessagesSquare], ["storage","存储",HardDrive],
] as const

function HoldHint({cancel,ready}:{cancel:boolean;ready:boolean}){
  const [left,setLeft]=useState(20)
  useEffect(()=>{
    const until=performance.now()+20000
    const id=window.setInterval(()=>setLeft(Math.max(0,Math.ceil((until-performance.now())/1000))),250)
    return ()=>window.clearInterval(id)
  },[])
  return <small>{cancel?"滑回继续":ready?"滑出取消":"开启麦克风中"} · 剩 {left} 秒</small>
}

function Wave({ active, input }: { active: boolean; input:boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current
    if ((!active && !input) || !el || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const samples = new Uint8Array(128)
    let frame = 0
    function draw() {
      const analyser = window.__ttsAudioAnalyser
      if(input){
        const levels=realtimeStore.inputLevels
        for(let i=0;i<levels.length;i++){
          const bar=el!.children[i] as HTMLElement
          bar.style.transform="scaleY("+(.12+.88*levels[i])+")"
        }
      }else if (analyser) {
        analyser.getByteFrequencyData(samples)
        for (let i=0; i<7; i++) {
          const bar = el!.children[i] as HTMLElement
          bar.style.transform = "scaleY(" + (.14 + samples[1+i*2]/255*.86) + ")"
        }
      }
      frame = requestAnimationFrame(draw)
    }
    draw()
    return () => {
      cancelAnimationFrame(frame)
      for (const bar of Array.from(el.children)) (bar as HTMLElement).style.removeProperty("transform")
    }
  }, [active,input])
  return <span ref={ref} className="island-wave" aria-hidden="true">{Array.from({length:7}, (_,i) => <i key={i}/>)}</span>
}

export function CompanionView({ runtime, characterSettings, theme, onThemeChange, onUpdateCharacterSettings, onTriggerCharacterAction }: CompanionViewProps) {
  const unpaired=mobile&&runtime.mobileLabel==="连接手机"
  const [panel, setPanel] = useState<Panel | null>(null)
  const [workspace,setWorkspace]=useState(()=>!mobile&&localStorage.getItem("jarvis.workspace")==="on")
  const [entry,setEntry]=useState<{tab:string;shared?:boolean}>()
  const [lastPanel, setLastPanel] = useState<Panel>("quick")
  const [holdMode,setHoldMode]=useState(()=>localStorage.getItem("jarvis.ptt")==="1")
  const [holding,setHolding]=useState(false)
  const [abandon,setAbandon]=useState(false)
  const [mounted,setMounted]=useState(false)
  const pressed=useRef(false)
  const interruptedAt=useRef(0)
  const timeout=useRef(0)
  const [settings, setSettings] = useState<Page | null>(null)
  const [lastPage, setLastPage] = useState<Page>("character")
  const [input, setInput] = useState("")
  const [speech, setSpeech] = useState<SpeechSettings | null>(null)
  const [working, setWorking] = useState(false)
  const [issue, setIssue] = useState("")
  const scroll = useRef<HTMLDivElement>(null)
  const textBox = useRef<HTMLTextAreaElement>(null)
  const [away,setAway]=useState(false)
  const sticky = useRef(true)
  const quickButton = useRef<HTMLButtonElement>(null)
  const isLive = runtime.connection === "live"
  const sleeping = runtime.sleeping || runtime.phase === "sleeping"
  const listening = isLive && runtime.micReady && !sleeping
  const connecting = runtime.connection === "connecting"
  const speaking = runtime.phase === "speaking"
  const thinking = runtime.phase === "thinking" || runtime.phase === "asr"
  const busy = runtime.interrupting || thinking || speaking
  const interruptible = speaking || runtime.phase === "thinking"
  const follow = characterSettings.followPointer && !characterSettings.manualHold && !characterSettings.paused
  const phase = connecting ? "connecting" : sleeping ? "sleeping" : speaking ? "speaking" : thinking ? "thinking" : listening ? "listening" : "idle"
  const textOnly=!!runtime.backend.textOnly
  const canHold=!mobile?!textOnly:!!(runtime.phone?.portable&&runtime.phoneVoice&&isLive&&!runtime.phone.pcSpeech)
  const push=holdMode&&canHold
  const warmTimer=useRef<number|undefined>(undefined)
  useEffect(()=>()=>window.clearTimeout(warmTimer.current),[])
  function anticipateVoice(){
    if(mobile||textOnly||connecting||busy)return
    if(push)realtimeStore.prepareHold()
    if(runtime.backend.profile==="local"&&runtime.connection==="offline"){
      window.clearTimeout(warmTimer.current)
      warmTimer.current=window.setTimeout(()=>{
        if(!document.hidden)void window.desktopApp?.startVoiceServices?.({preloadOnly:true}).catch(()=>{})
      },420)
    }
  }
  useEffect(()=>{
    if(mobile&&push)native("ptt","warm")
    if(!mobile&&push){
      const prepare=()=>{if(!document.hidden)realtimeStore.prepareHold()}
      document.addEventListener("visibilitychange",prepare)
      return ()=>document.removeEventListener("visibilitychange",prepare)
    }
  },[push])
  function chooseMode(value:boolean){
    if(!canHold||working||connecting||value===push)return
    if(pressed.current)finishHold(true)
    if(!value&&mobile)native("ptt","cancel")
    else if(runtime.micReady)void realtimeStore.muteMicrophone()
    localStorage.setItem("jarvis.ptt",value?"1":"0")
    setHoldMode(value)
  }
  function startHold(){
    if(pressed.current||!push)return
    interruptedAt.current=interruptible?performance.now():0
    if(interruptible)realtimeStore.interrupt()
    pressed.current=true;setHolding(true);setAbandon(false)
    void realtimeStore.beginHold()
    timeout.current=window.setTimeout(()=>finishHold(true),20000)
  }
  function finishHold(cancel:boolean){
    if(!pressed.current)return
    if(interruptedAt.current&&performance.now()-interruptedAt.current<220)cancel=true
    interruptedAt.current=0
    pressed.current=false;window.clearTimeout(timeout.current)
    setHolding(false);setAbandon(false)
    void realtimeStore.endHold(cancel)
  }
  useEffect(()=>{
    const cancel=()=>finishHold(true)
    window.addEventListener("blur",cancel)
    document.addEventListener("visibilitychange",cancel)
    return ()=>{cancel();window.removeEventListener("blur",cancel);document.removeEventListener("visibilitychange",cancel)}
  },[])
  useEffect(()=>{
    if(panel)return
    const id=window.setTimeout(()=>setMounted(false),240)
    return ()=>window.clearTimeout(id)
  },[panel])
  const primary = textOnly&&!busy?"开启语音":holding ? abandon?"松开取消":runtime.micReady?"松开发送":"正在准备" : push&&!busy&&!runtime.phonePreparing?"按住说话":runtime.phonePreparing ? "正在准备语音" : mobile && !isLive ? unpaired?"扫码配对":runtime.mobileLabel??"设备管理" : mobile && !runtime.phoneVoice ? "跨端设备" : runtime.interrupting ? "正在停止" : connecting ? "正在连接" : speaking ? "正在朗读" : thinking ? (runtime.phase === "asr" ? "正在识别" : "正在思考") : sleeping ? "唤醒栖络" : listening ? "正在聆听" : "连续对话"
  const voiceLabel = push?primary:interruptible ? "停止回应" : listening ? "进入待机" : primary
  const engine = runtime.backend.profile==="cloud"?"轻量云端":runtime.backend.profile==="balanced"?"均衡":speech ? engines[speech.engine]?.split(" · ")[0] : null
  const subtitle = textOnly&&!busy?"选择运行模式和语音接口":push?(interruptible?"轻点停止 · 按住插话":runtime.phase==="asr"?"已松开 · 正在转写":runtime.phonePreparing||"松开发送 · 滑出取消"):mobile ? !isLive?"打开设备中心":!runtime.phoneVoice?"手机已配对":runtime.phonePreparing?runtime.phonePreparing:interruptible?"开口打断 · 轻点停止":listening?"轻点关闭麦克风":runtime.phone?.portable&&!runtime.phone.pcSpeech?"随身模式 · 连续对话":"轻点开始 · 自动接续" : connecting ? "正在准备语音服务" : interruptible ? "轻点停止" : sleeping ? "轻点唤醒" : [engine, speech && modes[speech.mode]].filter(Boolean).join("  ·  ") || "轻点开始 · 自动接续"
  const shared=runtime.center?.flow
  const sites:Record<string,string>={pc:"电脑",phone:"手机",x3:"开发板",vps:"服务器"}
  const labels:Record<string,string>={queued:"已排队",running:"执行中",confirm:"待确认",failed:"失败",done:"已完成",partial:"部分完成",cancelled:"已取消"}
  const latestText = runtime.messages.at(-1)?.text

  function show(next: Panel | null) {
    if (next) {setMounted(true);setLastPanel(next)}
    if(next!=="devices")setEntry(undefined)
    setPanel(next)
  }
  function toggle(next: Panel) { show(next === panel ? null : next) }
  function openSettings(page: Page) {
    if(mobile&&page==="sessions")page="runtime"
    setLastPage(page)
    setSettings(page)
  }
  useEffect(()=>{if(unpaired)show("devices")},[unpaired])
  useEffect(()=>{if(textOnly)show("chat")},[textOnly])
  const mesh = useMesh(panel === "devices", kind => {
    if (kind === "stop" && interruptible) realtimeStore.interrupt()
    if (kind === "resume") show("chat")
  })

  useEffect(() => {
    void realtimeStore.bootstrap()
    let disposed = false
    const sync = () => { void desktop().getSpeechSettings?.().then(next => {
      if (!disposed) setSpeech(next)
    }).catch(() => {}) }
    sync()
    window.addEventListener("jarvis:speech-settings", sync)
    return () => { disposed = true; window.removeEventListener("jarvis:speech-settings", sync) }
  }, [])

  useEffect(() => {
    if (panel !== "chat") return
    sticky.current = true
    setAway(false)
    if(!mobile)textBox.current?.focus({ preventScroll: true })
  }, [panel])
  useEffect(() => {
    if (panel === "chat" && sticky.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [panel, runtime.messages.length, latestText])
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (settings || event.isComposing || event.repeat || event.defaultPrevented) return
      if (event.key === "Escape" && panel) { show(null); quickButton.current?.focus() }
      if (!(event.ctrlKey || event.metaKey)) return
      if (event.key === ",") { event.preventDefault(); openSettings("runtime") }
      if (event.key.toLowerCase() === "j") { event.preventDefault(); show(panel === "chat" ? null : "chat") }
    }
    const dismiss = (event: PointerEvent) => {
      if (!settings && panel && !(event.target as Element).closest(".voice-island, .shell-header, .workspace-rail")) show(null)
    }
    window.addEventListener("keydown", keyboard)
    window.addEventListener("pointerdown", dismiss)
    return () => { window.removeEventListener("keydown", keyboard); window.removeEventListener("pointerdown", dismiss) }
  }, [settings,panel])

  const act = async (fn: () => Promise<unknown>, message: string) => {
    if (working || connecting) return
    setWorking(true)
    setIssue("")
    try { await fn() } catch { setIssue(message) } finally { setWorking(false) }
  }
  function activate() {
    if(mobile&&runtime.phonePreparing){native("mic");return}
    if(mobile&&(!isLive||!runtime.phoneVoice)){toggle("devices");return}
    if (interruptible) { realtimeStore.interrupt(); return }
    if(textOnly){openSettings("runtime");return}
    void act(async () => {
      if (listening) { await realtimeStore.setSleeping(true); return }
      if (!isLive || !runtime.micReady) await realtimeStore.connect(true)
      if (sleeping) await realtimeStore.setSleeping(false)
    }, "无法开启语音，请检查麦克风权限。")
  }
  const create = () => void act(async () => {
    await realtimeStore.createSession()
    setInput("")
    show("chat")
  }, "新建会话失败，请稍后再试。")
  const send = async (again?:string,editId?:string) => {
    const text = (again??input).trim()
    if (!text || busy || working || connecting) return false
    let sent=false
    await act(async () => {
      // A typed turn must never wait for ASR, microphone permissions or TTS.
      if (!isLive && (mobile||!window.desktopApp?.textPrompt)) await realtimeStore.connect(false)
      if (sleeping) await realtimeStore.setSleeping(false)
      if (!realtimeStore.sendText(text,editId)) throw new Error()
      sent=true
      sticky.current = true
      if(!again)setInput(value=>value===input?"":value)
      setAway(false)
      if(!mobile)textBox.current?.focus()
    }, "消息未发送，已保留草稿。")
    return sent
  }
  function changeMode(mode: string) {
    if (!speech || speech.mode === mode) return
    void act(async () => {
      const value = await desktop().saveSpeechSettings?.({ ...speech, mode })
      if (!value) throw new Error()
      setSpeech(value)
    }, "无法保存对话方式。")
  }

  // Only the empty home screen can safely be reconstructed from saved settings.
  const home = (!panel && !mounted) || (textOnly && panel === "chat")
  const canPark = !mobile && !workspace && !settings && home && !input && !holding && !runtime.sharedDevice &&
    !working && !issue && !busy && !sleeping && !runtime.micReady && !runtime.error &&
    runtime.connection === "offline" && runtime.messages.length === 0
  return <div data-parkable={canPark?"yes":"no"} className={mobile?"companion-shell handset":"companion-shell"} data-panel={panel ?? "closed"} data-phase={phase} data-capture={holding?(abandon?"cancel":"record"):"idle"}>
    <header className="shell-header app-drag-region">
      <div className="shell-brand"><JarvisLogo/><strong>{mobile?"栖络":"栖络 Qilo"}</strong></div>
      {mobile&&<button className="mesh-indicator" aria-expanded={panel==="devices"} onClick={()=>toggle("devices")}>
        {unpaired?<QrCode/>:<i data-online={isLive}/>}{unpaired?"扫码配对":"设备管理"}<ChevronRight/>
      </button>}
      {!mobile&&window.desktopApp?.phoneOpen&&<button className="pair-desktop app-no-drag" onClick={()=>{
        if(runtime.backend.needsMobile){openSettings("storage");return}
        void window.desktopApp?.phoneOpen?.().catch(()=>setIssue("设备中心正在启动，请稍后重试。"))
      }}><QrCode/>连接手机</button>}
      {!mobile && <button className="mesh-indicator app-no-drag" aria-expanded={panel === "devices"} aria-label="跨端设备" title={mesh?.notice || "跨端设备"}
        onClick={() => toggle("devices")}><i data-online={!!mesh && !mesh.offline && mesh.online > 0}/>{!mesh || mesh.offline ? "设备管理" : "设备管理"}{mesh?.notice && <span className="mesh-notice">{mesh.notice}</span>}<ChevronRight/></button>}
      <nav className="shell-tools app-no-drag" aria-label="工作区">
        {!mobile&&<button className="workspace-toggle" title="切换工作台" aria-label="工作台视图" aria-pressed={workspace} onClick={()=>{
          localStorage.setItem("jarvis.workspace",workspace?"off":"on");setWorkspace(!workspace)
        }}><PanelsTopLeft/>{workspace?"精简视图":"工作台"}</button>}
        <button title="新建对话" aria-label="新建对话" onClick={create} disabled={busy || working || connecting}><Plus/></button>
        <button title="历史会话" aria-label="历史会话" onClick={() => openSettings("sessions")}><History/></button>
        <button title="切换主题" aria-label="切换主题" onClick={() => onThemeChange(theme === "dark" ? "light" : "dark")}>{theme === "dark" ? <Sun/> : <Moon/>}</button>
        <button title="设置 · Ctrl + ," aria-label="设置" onClick={() => openSettings("runtime")}><Settings2/></button>
      </nav>
      {window.desktopWindow && <div className="shell-windows app-no-drag">
        <button title="最小化" aria-label="最小化" onClick={() => void window.desktopWindow?.minimize?.()}><Minus/></button>
        <button title="最大化或还原" aria-label="最大化或还原" onClick={() => void window.desktopWindow?.toggleMaximize?.()}><Maximize2/></button>
        <button title="隐藏到托盘" aria-label="隐藏到托盘" onClick={() => void window.desktopWindow?.close?.()}><X/></button>
      </div>}
    </header>
    {workspace&&!mobile&&<Workspace info={mesh} open={tab=>{
      if(tab==="会话"){openSettings("sessions");return}
      if(tab==="模型"){openSettings("runtime");return}
      show("devices");setEntry({tab})
    }}/>}
    <main className="ambient-stage">
      <div className="orb-anchor">
        <div className="orb-light" />
        <div className="orb-reflection"/>
        <GrokCharacterHost phase={runtime.phase} />
      </div>
    </main>

    <div className="voice-island app-no-drag" data-open={!!panel} data-view={lastPanel}>
      {(issue || runtime.error) && <button className="island-error" role="alert" onClick={() => {
        if (issue) setIssue("")
        else realtimeStore.clearError()
      }}>{issue || runtime.error}<X/></button>}
      <section className="island-content" aria-hidden={!panel} inert={!panel} aria-label={titles[lastPanel]}>
        <div key={lastPanel} className="island-page">
          <div className="island-title">
            <strong>{mobile&&lastPanel==="devices"?"设备管理":titles[lastPanel]}</strong>
            {lastPanel==="chat"&&(mobile?shared&&<span className="thread-label">已同步</span>:
              !!Object.keys(runtime.routes??{}).length&&<select className="thread-choice" aria-label="当前对话范围" disabled={busy||working||connecting}
                value={runtime.sharedDevice??""} onChange={e=>void realtimeStore.chooseDevice(e.currentTarget.value)}>
                {Object.keys(runtime.routes??{}).map(label=><option key={label} value={label}>{runtime.reconnecting&&runtime.sharedDevice===label?"重连中":"共享"} · {label}</option>)}
                <option value="">本机私聊</option>
              </select>)}
            {!mobile && lastPanel === "chat" && <button onClick={() => openSettings("sessions")} title="历史会话" aria-label="打开历史会话"><History/></button>}
            {lastPanel === "quick" && <button onClick={() => openSettings("runtime")} title="模型与语音" aria-label="模型与语音"><Settings2/></button>}
            <button onClick={() => show(null)} title="收起" aria-label="收起面板"><X/></button>
          </div>
          {mounted && lastPanel === "devices" && (mobile?<PhonePanel/>:<MeshPanel info={mesh} entry={entry} ask={()=>{
            setInput(value=>value||"请调用 device_resources 实时比较我添加的设备。我要存放 5 GiB 的资料，哪台磁盘空间更合适？列出数据和理由，不移动文件。")
            show("chat")
          }}/>)}
          {mounted && lastPanel === "quick" && <div className="island-quick">
            {speech && <div className="mode-picker" role="group" aria-label="对话方式" data-mode={speech.mode}>
              {Object.entries(modes).map(([key,label]) => <button key={key} disabled={working || connecting} onClick={() => changeMode(key)} aria-pressed={speech.mode === key}>{label}</button>)}
            </div>}
            {canHold&&<div className="hold-picker" role="group" aria-label="录音方式">
              <button aria-pressed={!holdMode} onClick={()=>chooseMode(false)}>连续对话</button>
              <button aria-pressed={holdMode} onClick={()=>chooseMode(true)}>按住说话</button>
            </div>}
            {mobile&&<small>{canHold?"手机语音支持连续对话和按住说话":"电脑语音支持连续对话，按住说话需切回手机语音"}</small>}
            <VolumeControl />
            <button className="quick-row" onClick={() => openSettings("runtime")}><Headphones/>{mobile?"模型与语音":"声音与麦克风"}<span>{engine}</span><ChevronRight/></button>
            <div className="quick-row"><MousePointer2/>跟随指针<Switch aria-label="跟随指针" checked={follow} onCheckedChange={on => onUpdateCharacterSettings(on ? { followPointer:true, paused:false, manualHold:false } : { followPointer:false })}/></div>
            <div className="quick-tray">
              <button onClick={() => openSettings("character")}><Sparkles/>角色</button>
              <button onClick={() => show("devices")}><Network/>设备</button>
              <button disabled={!runtime.micReady || busy || working} onClick={() => void act(async () => {
                if (sleeping) await realtimeStore.setSleeping(false)
                await realtimeStore.muteMicrophone()
              }, "麦克风关闭失败。")}><MicOff/>{runtime.micReady ? "关麦" : "已关麦"}</button>
            </div>
          </div>}
          {mounted && lastPanel === "chat" && <>
            <div className="conversation-flow" ref={scroll} onScroll={({currentTarget: el}) => {
              sticky.current = el.scrollHeight - el.scrollTop - el.clientHeight < 45
              setAway(!sticky.current)
            }}>
              {shared&&runtime.before&&<button className="thread-earlier" onClick={()=>{
                sticky.current=false
                void realtimeStore.chatAction("history",{before:runtime.before})
              }}>查看更早的对话</button>}
              {!!shared?.through&&<small className="thread-label">Pi 已整理早期上下文 · 可查看原文</small>}
              {!runtime.messages.length ? <div className="chat-empty">
                <Illustration kind="text"/>
                <strong>今天想做点什么？</strong>
                <div>{([
                  [CalendarDays,"安排今天","帮我梳理今天的计划，按优先级排列。"],
                  [ListChecks,"整理要点","把下面的内容整理成要点和待办事项："],
                  [FolderSearch,"查找资料","帮我在知识库里查找："],
                ] as const).map(([Icon,label,prompt])=><button key={label} onClick={()=>{
                  setInput(prompt);textBox.current?.focus()
                }}><Icon/>{label}</button>)}</div></div>
                : runtime.messages.map((message,i,list) => <Fragment key={message.id}><ChatBubble message={message}
                  locked={busy||working||connecting} limit={mobile&&!shared?1200:undefined}
                  replace={!shared&&i===list.length-2&&list[i+1]?.role==="assistant"&&!list[i+1].tool}
                  edit={message.role==="user"?text=>send(text,message.id):undefined}
                  retry={!busy&&!working&&!connecting&&i===list.length-1&&message.role==="assistant"&&!message.tool&&list[i-1]?.role==="user"?()=>send(list[i-1].text,list[i-1].id):undefined}/>
                  {shared?.turns.filter(t=>message.id==="shared-"+t.id+"-a").map(t=><Fragment key={t.id}>
                    {t.helpers?.map((h,index)=><small className="thread-label" key={index}>{sites[t.owner]} → {sites[h.site]} · {labels[h.phase]??h.phase}</small>)}
                    {["running","queued"].includes(t.phase)&&<button className="thread-earlier" onClick={()=>void realtimeStore.chatAction("halt",{id:t.id})}>停止{sites[t.owner]}本轮任务</button>}
                    {t.tasks.map(item=>{
                      const job=runtime.center?.jobs.find(j=>j.id===item.id)
                      const confirm=job?.state==="confirm"
                      return <section key={item.id} className="thread-receipt">
                        <strong>{sites[job?.delegate||t.owner]} · {item.name}</strong>
                        <span>{labels[item.state]??item.state}</span>
                        {confirm&&<><p>{job.arg}</p>
                          {job.kind==="app"?(mobile?<button onClick={()=>native("reviewApp",JSON.stringify({id:job.id,arg:job.arg}))}>核对应用和步骤</button>:<span>请在手机上核对应用和步骤</span>):
                            <button onClick={()=>void realtimeStore.chatAction("approve",{id:item.id})}>确认执行</button>}
                          <button onClick={()=>void realtimeStore.chatAction("cancel",{id:item.id})}>取消</button></>}
                        {job?.result&&<p>{job.result}</p>}
                      </section>
                    })}
                  </Fragment>)}
                </Fragment>)}
            </div>
            {away&&<button className="chat-jump" aria-label="回到最新消息" onClick={()=>{if(scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight}}><ArrowDown/></button>}
            <form className="chat-entry" onSubmit={event=>{event.preventDefault();send()}}>
              <InputGroup>
                <InputGroupTextarea rows={1} ref={textBox} value={input} maxLength={mobile&&!shared?1200:undefined}
                  onChange={e=>setInput(e.target.value)}
                  onKeyDown={e=>{
                    if(e.key!=="Enter"||e.nativeEvent.isComposing||e.keyCode===229||e.shiftKey||mobile)return
                    e.preventDefault();send()
                  }}
                  aria-label="输入消息" placeholder={busy?"可先输入下一条消息":"给栖络发消息"}/>
                <InputGroupAddon align="inline-end">
                  {interruptible?<InputGroupButton key="stop" size="icon-sm" aria-label="停止当前回复" title="停止当前回复" type="button" onClick={()=>realtimeStore.interrupt()}><Square fill="currentColor"/></InputGroupButton>:
                  <InputGroupButton key="send" size="icon-sm" aria-label="发送消息" type="submit" disabled={!input.trim()||busy||working||connecting}><ArrowUp/></InputGroupButton>}
                </InputGroupAddon>
              </InputGroup>
            </form>
          </>}
        </div>
      </section>

      <IslandActivity open={!!panel||!!settings} center={runtime.phone?.kernel} alerts={runtime.phone?.alerts}
        visit={page=>{show("devices");window.requestAnimationFrame(()=>window.dispatchEvent(new CustomEvent("jarvis-visit",{detail:page})))}}/>
      <div className="island-bar">
        <button className="voice-main" data-hold={push} data-pressed={holding} data-cancel={abandon}
          onPointerEnter={anticipateVoice} onPointerLeave={()=>window.clearTimeout(warmTimer.current)}
          disabled={!push&&(connecting || runtime.interrupting || (!interruptible && working))}
          onPointerDown={e=>{if(push&&e.button===0&&e.isPrimary){e.currentTarget.setPointerCapture(e.pointerId);startHold()}}}
          onPointerMove={e=>{if(pressed.current&&e.isPrimary){const b=e.currentTarget.getBoundingClientRect();setAbandon(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)}}}
          onPointerUp={e=>{if(e.isPrimary&&pressed.current){const b=e.currentTarget.getBoundingClientRect();finishHold(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)}}}
          onPointerCancel={()=>finishHold(true)} onLostPointerCapture={()=>finishHold(true)}
          onContextMenu={e=>{if(push)e.preventDefault()}}
          onBlur={()=>finishHold(true)}
          onKeyDown={e=>{if(push&&[" ","Enter"].includes(e.key)){e.preventDefault();if(!e.repeat)startHold()}if(e.key==="Escape")finishHold(true)}}
          onKeyUp={e=>{if(push&&[" ","Enter"].includes(e.key)){e.preventDefault();finishHold(false)}}}
          onClick={push?undefined:activate} aria-label={voiceLabel} title={voiceLabel}>
          <span className="voice-core">
            {holding&&<svg aria-hidden="true" className="hold-clock" viewBox="0 0 54 54"><circle cx="27" cy="27" r="25" pathLength="1"/></svg>}
            {holding ? abandon?<X/>:<Mic/> : connecting ? <LoaderCircle className="spin-icon"/> : interruptible ? <Square fill="currentColor"/> : sleeping ? <Moon/> : <Mic/>}</span>
          <span className="voice-label" aria-live="polite"><strong key={primary}>{primary}</strong>{holding?<HoldHint cancel={abandon} ready={runtime.micReady}/>:<small>{subtitle}</small>}</span>
          <Wave active={speaking} input={holding&&!mobile}/>
        </button>
        {canHold&&<button className="capture-switch" disabled={working||connecting||holding||busy}
          aria-label={push?"切换到连续对话":"切换到按住说话"} title={push?"切换到连续对话":"切换到按住说话"}
          onClick={()=>chooseMode(!push)}>{push?"连续对话":"按住说话"}</button>}
        <button className="island-round" title="文字对话 · Ctrl + J" aria-label="文字对话" aria-expanded={panel === "chat"} onClick={() => toggle(mobile&&(!runtime.phoneVoice||!isLive)?"devices":"chat")}><MessageCircle/></button>
        <button className="island-round" ref={quickButton} title={panel ? "收起" : "快捷控制"} aria-label={panel ? "收起灵动岛" : "快捷控制"} aria-expanded={!!panel}
          onClick={() => show(panel ? null : "quick")}><ChevronUp className="island-chevron"/></button>
      </div>
    </div>
    <Sheet open={!!settings} onOpenChange={open => {if (!open) setSettings(null)}}>
      <SheetContent side="right" className="companion-pane app-no-drag">
        <SheetHeader className="pane-header"><SheetTitle className="flex items-center gap-2"><Settings2 className="size-4"/>设置</SheetTitle></SheetHeader>
        <Tabs value={settings ?? lastPage} onValueChange={page => openSettings(page as Page)} className="pane-tabs min-h-0 flex-1 gap-0">
          <TabsList className="pane-nav">{links.filter(([key])=>!mobile||(key!=="sessions"&&key!=="storage")).map(([key, title, Icon]) => <TabsTrigger key={key} value={key}><Icon/>{title}</TabsTrigger>)}</TabsList>
          <TabsContent value="character" className="pane-page">
            <CharacterSettingsPanel settings={characterSettings} onSettingsChange={onUpdateCharacterSettings} onAction={onTriggerCharacterAction}/>
          </TabsContent>
          <TabsContent value="runtime" className="pane-page"><ModelPanel devices={()=>{setSettings(null);show("devices")}}/></TabsContent>
          <TabsContent value="storage" className="pane-page"><StoragePanel/></TabsContent>
          <TabsContent value="sessions" className="pane-page"><SessionPanel/></TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  </div>
}
