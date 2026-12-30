// One-time, offline import from the old file: origin before the first Tauri launch.
const {app,BrowserWindow}=require("electron")
const fs=require("node:fs"),path=require("node:path")
const source=path.join(process.env.APPDATA,"Whispera")
const dest=path.resolve(__dirname,"../../../jarvis/runtime/desktop-ui.json")
if(fs.existsSync(dest)||!fs.existsSync(path.join(source,"Local Storage","leveldb")))app.exit(0)
else {
  app.setPath("userData",source)
  app.disableHardwareAcceleration()
  app.whenReady().then(async()=>{
    const win=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true}})
    win.webContents.session.webRequest.onBeforeRequest((details,reply)=>reply({cancel:!details.url.startsWith("file:")}))
    // Only a blank local document runs. Never execute the old application.
    await win.loadFile(path.join(__dirname,"migrate-ui.html"))
    const values=await win.webContents.executeJavaScript(
      'Object.fromEntries(Object.entries(localStorage).filter(([k,v])=>/^(jarvis\\.(react\\.(theme|character)|character\\.settings|realtime\\.(session-id|volume|microphone)|workspace|ptt)|qilo-(private|main-pair))$/.test(k)&&v.length<65536))')
    fs.writeFileSync(dest,JSON.stringify(values),{flag:"wx"})
    console.log("Imported",Object.keys(values).length,"UI preferences")
    app.exit(0)
  }).catch(()=>app.exit(1))
}
