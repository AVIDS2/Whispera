// Only compiled with --features smoke. No remote automation port.
window.addEventListener("DOMContentLoaded",async()=>{
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const report={origin:location.origin,secure:isSecureContext}
  const emit=id=>window.__TAURI__.core.invoke("dispatch",{channel:"smoke",id,args:[{...report,stage:id,scene:!!window.__whisperaVisual,
    visualNodes:document.querySelector("#sceneBackdrop")?.childElementCount}]})
  try {
    await wait(2200)
    const app=window.desktopApp
    const prior=localStorage.getItem("qa.park")
    if(prior){
      localStorage.removeItem("qa.park")
      Object.assign(report,JSON.parse(prior))
      report.reopened=!!(await app.getInfo())&&!!document.querySelector(".island-round")
      await emit("done")
      return
    }
    report.shell=!!document.querySelector('.companion-shell')
    report.island=!!document.querySelector('.island-round')
    report.scene=!!document.querySelector('canvas, .character-scene, [data-character]')
    report.character=!!localStorage.getItem("jarvis.character.settings")
    report.ready=!!app
    await emit("start")
    report.info=await app.getInfo()
    const config=await app.getBackendConfig()
    report.textOnly=config.textOnly
    report.profile=config.profile
    if(config.httpBase==="http://127.0.0.1:39339"){
      await emit("home")
      const dt=[]
      let prev=performance.now()
      const frame=t=>{if(t>prev)dt.push(t-prev);prev=t;requestAnimationFrame(frame)}
      requestAnimationFrame(frame)
      await wait(9000)
      report.fps=Math.round(dt.length/9)
      report.p95=dt.sort((a,b)=>a-b)[Math.floor(dt.length*.95)]
      report.visible=!document.hidden
      await emit("picker")
      report.deviceButtons=document.querySelectorAll('[aria-label="跨端设备"]').length
      document.querySelector('[aria-label="跨端设备"]')?.click()
      await wait(1500)
      document.querySelector(".qdev .add")?.click()
      await wait(400)
      report.choices=[...document.querySelectorAll(".qdev .pick button")].map(b=>b.textContent)
      report.localReading=!!document.querySelector(".qdev .reading small")
      report.noFixedHosts=!document.querySelector(".mesh-panel")?.innerText.match(/X3|VPS/)
      await emit("done")
      return
    }
    report.components=!!(await app.components("read"))
    report.speech=!!(await app.getSpeechSettings())
    report.modelPanel=!!(await app.modelRequest({type:"models"}))?.ok
    if(config.httpBase==="http://127.0.0.1:39338"&&config.profile!=="local"){
      for(const kind of ["asr","tts"]){
        const reply=await app.modelRequest({type:"speechApi",kind,op:"apply",baseUrl:"http://127.0.0.1:39336/v1",
          secret:"smoke-only",model:"test-model",voice:"test"})
        report[kind]=reply.ok
      }
      Object.assign(config,await app.getBackendConfig())
      report.textOnly=config.textOnly
    }
    report.micSupport=!!navigator.mediaDevices?.getUserMedia
    document.querySelector('[aria-label="设置"]')?.click()
    await wait(1500)
    report.choices=document.querySelectorAll(".vp-options button").length
    report.selected=document.querySelector('.vp-options button[aria-pressed="true"]')?.textContent
    const modes=["cloud","balanced","local"]
    const i=modes.indexOf(report.profile)
    if(i>=0 && config.httpBase==="http://127.0.0.1:39338"){
      for(const index of [(i+1)%3,i]){
        const button=document.querySelectorAll(".vp-options button")[index]
        button.click()
        for(let n=0;n<40 && (button.disabled||button.getAttribute("aria-pressed")!=="true");n++)await wait(100)
        if((await app.getBackendConfig()).profile!==modes[index])throw Error("mode switch "+index)
      }
      report.switchOK=true
    }
    document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true}))
    await emit("idle")
    await wait(6200)
    await emit("warming")
    if(!config.textOnly && config.httpBase==="http://127.0.0.1:39338"){
      const start=performance.now()
      await app.startVoiceServices({})
      report.startMs=Math.round(performance.now()-start)
      const url=new URL(config.wsUrl)
      if(url.hostname!=="127.0.0.1"||url.port!=="39338")throw Error("wrong port")
      url.searchParams.set("capture","hold")
      const socket=new WebSocket(url)
      const types=[]
      socket.onmessage=e=>{const p=JSON.parse(e.data);types.push(p.type)}
      await new Promise((ok,no)=>{socket.onopen=ok;socket.onerror=()=>no(Error("socket"))})
      const send=(type,props={})=>socket.send(JSON.stringify({type,...props}))
      send("session.start",{session_id:"smoke",playback_feedback:false})
      await wait(1500)
      report.hold=types.includes("session.ready")
      await emit("hold")
      await wait(4800)
      await emit("switching")
      send("capture.mode",{mode:"continuous"})
      send("ping")
      const mic=setInterval(()=>{if(socket.readyState===1)socket.send(new Int16Array(512))},32)
      await wait(14000)
      report.continuous=types.includes("pong")
      await emit("continuous")
      await wait(5500)
      clearInterval(mic)
      send("capture.mode",{mode:"hold"})
      socket.close()
      await app.stopVoiceServices()
      if(config.profile==="cloud"){
        localStorage.setItem("qa.park",JSON.stringify(report))
        await emit("parked")
        await window.__TAURI__.core.invoke("window_action",{op:"park"})
        return
      }
    }
  }catch(e){report.error=String(e).slice(0,110)}
  await emit("done")
})
