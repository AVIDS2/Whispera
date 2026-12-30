// Run with the bundled Electron. No gateway, real microphone or personal profile.
const {app, BrowserWindow, ipcMain, session} = require('electron')
const fs=require('node:fs'), path=require('node:path'), os=require('node:os')
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'qilo-render-check-'))
app.setPath('userData',profile)
app.disableHardwareAcceleration()
const defaults={backgroundThrottling:false}
const policy=path.resolve(__dirname,'../resident.cjs')
const budget=fs.existsSync(policy)&&!process.env.QILO_BASELINE ? require(policy) : null
budget?.configure(app)
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))
app.on("window-all-closed",()=>{})
app.whenReady().then(async()=>{
  session.defaultSession.setPermissionRequestHandler((wc,permission,reply)=>reply(false))
  for (const name of ['jarvis:mesh-status','jarvis:set-session-id','jarvis:get-session-id','jarvis:list-sessions','voice-services:get-status','llm:get-config','tts:get-config','speech:get']) ipcMain.handle(name,()=>null)
  ipcMain.handle('app:get-info',()=>({version:'local-test'}))
  ipcMain.handle('backend:get-config',()=>({bridgeManaged:true,textOnly:true}))
  const makeWindow=()=>new BrowserWindow({width:1440,height:920,show:false,webPreferences:{
    ...defaults,preload:path.resolve(__dirname,'../preload.js'),sandbox:false,contextIsolation:true}})
  const win=makeWindow()
  budget?.attach(win,()=>true,()=>win.destroy(),1200)
  const wc=win.webContents
  await win.loadFile(path.resolve(__dirname,'../renderer-react/dist/index.html'))
  await delay(2500)
  async function sample(stage) {
    const m=app.getAppMetrics()
    const mem=all=>Math.round(all.reduce((a,b)=>a+b.memory.workingSetSize,0)/1024)
    console.log(JSON.stringify({stage,ws:mem(m),renderer:mem(m.filter(p=>p.type==='Tab')),
      heap:await wc.executeJavaScript("Math.round(performance.memory.usedJSHeapSize/1048576)"),
      ready:await wc.executeJavaScript("!!document.querySelector('.island-round')")}))
  }
  await sample('loaded')
  const edit=async text=>{
    await wc.executeJavaScript("(()=>{const el=document.querySelector('textarea');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(el,"+JSON.stringify(text)+");el.dispatchEvent(new Event('input',{bubbles:true}))})()")
    await delay(150)
  }
  await edit("unsent")
  win.emit('hide')
  await delay(4500)
  await sample('hidden')
  win.emit('show')
  await delay(250)
  await sample('restored')
  if(await wc.executeJavaScript("document.querySelector('textarea').value")!=="unsent") throw Error("draft lost")
  if (budget) {
    await edit("")
    const empty=await wc.executeJavaScript("document.querySelector('.companion-shell').dataset.parkable")
    console.log("parkable",empty)
    win.emit("hide")
    await delay(3000)
    console.log("parked",win.isDestroyed(), "ws",Math.round(app.getAppMetrics().reduce((n,m)=>n+m.memory.workingSetSize,0)/1024))
    if (!win.isDestroyed()) throw Error("empty renderer stayed resident")
    const start=Date.now()
    const restored=makeWindow()
    await restored.loadFile(path.resolve(__dirname,'../renderer-react/dist/index.html'))
    for(let i=0;i<60;i++){
      if(await restored.webContents.executeJavaScript("!!document.querySelector('textarea') && !!window.__whisperaVisual"))break
      await delay(50)
    }
    if(!await restored.webContents.executeJavaScript("!!document.querySelector('textarea') && !!window.__whisperaVisual"))throw Error("restore failed")
    console.log("recreated home and character in",Date.now()-start,"ms")
    restored.destroy()
  } else win.destroy()
  app.exit(0)
}).catch(err=>{console.error(err);app.exit(1)})
