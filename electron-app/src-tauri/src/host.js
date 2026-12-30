// Loaded before React. All application calls share one private stdio channel.
if (window === window.top && location.origin === "http://tauri.localhost") {
  const t = window.__TAURI__
  const pending = new Map(), events = new Map()
  const shell = (op) => t.core.invoke("window_action", {op})
  const ready = t.event.listen("qilo-message", ({payload:p})=>{
    if (p.id) {
      const f = pending.get(p.id)
      if(f){pending.delete(p.id);clearTimeout(f.timer);p.error?f.reject(Error(p.error)):f.resolve(p.value)}
    } else if (p.event) {
      for(const callback of events.get(p.event)||[]) callback(null,p.value)
    }
  })
  async function request(channel, ...args) {
    if(channel.startsWith("window:") || channel==="app:hide-window")return shell(channel)
    await ready
    const id=crypto.randomUUID()
    return new Promise((resolve,reject)=>{
      const fail=err=>{clearTimeout(pending.get(id)?.timer);pending.delete(id);reject(err)}
      pending.set(id,{resolve,reject,timer:setTimeout(()=>fail(Error("本机服务无响应")),190000)})
      t.core.invoke("dispatch",{id,channel,args}).catch(fail)
    })
  }
  const ipcRenderer = {
    invoke:request,
    send:(...args)=>void request(...args).catch(()=>{}),
    on:(event,fn)=>{if(!events.has(event))events.set(event,new Set());events.get(event).add(fn)},
    removeListener:(event,fn)=>events.get(event)?.delete(fn)
  }
  const contextBridge={exposeInMainWorld:(k,v)=>Object.defineProperty(window,k,{value:Object.freeze(v)})}
  window.addEventListener("mousedown",e=>{
    if(e.button===0&&e.target.closest?.(".app-drag-region")&&!e.target.closest("button,input,textarea,a,.app-no-drag"))
      void shell(e.detail===2?"window:toggle-maximize":"drag")
  })
  window.addEventListener("click",e=>{
    const link=e.target.closest?.("a[href]")
    if(link&&/^https?:/.test(link.protocol)&&link.origin!==location.origin){
      e.preventDefault(); void request("external:open",link.href)
    }
  },true)
  let lastPrepare=0
  function prepare(){
    if(Date.now()-lastPrepare<30000)return
    lastPrepare=Date.now()
    ipcRenderer.send("resident:prepare")
  }
  window.addEventListener("focus",prepare)
  window.addEventListener("keydown",prepare)
  let park
  t.event.listen("qilo-visibility",({payload:visible})=>{
    clearTimeout(park)
    for(const fn of events.get("resident:visuals")||[])fn(null,visible)
    if(!visible)park=setTimeout(()=>{
      if(document.querySelector('.companion-shell[data-parkable="yes"]')&&!document.querySelector('dialog[open],[role="dialog"]'))void shell("park")
    },120000)
  })
  if(!localStorage.getItem("qilo.migrated.v1")){
    for(const [key,value] of Object.entries(__SEED__))if(typeof value==="string"&&localStorage.getItem(key)==null)localStorage.setItem(key,value)
    localStorage.setItem("qilo.migrated.v1","1")
  }
  // PRELOAD
}
