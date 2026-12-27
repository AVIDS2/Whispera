// Standalone Electron smoke test with a temporary profile and no real provider credentials.
const { app, BrowserWindow, ipcMain } = require("electron")
const fs = require("node:fs")
const path = require("node:path")
const os = require("node:os")
const assert = require("node:assert/strict")
const { speechSettings } = require("../speech-settings.cjs")
const root = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-speech-"))
app.setPath("userData", root)
app.disableHardwareAcceleration()
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
app.whenReady().then(async () => {
  const local = speechSettings(root, {DASHSCOPE_API_KEY:"test", DOUBAO_TTS_API_KEY:"test"})
  assert.equal(local.read().available.cloud,false)
  assert.throws(() => local.save({...local.read(),engine:"qwen-live"}))
  const settings = speechSettings(root, {DASHSCOPE_API_KEY:"test", DOUBAO_TTS_API_KEY:"test", JARVIS_ALLOW_CLOUD_TTS:"1"})
  fs.writeFileSync(path.join(root,"melo.enabled"),"")
  assert.throws(() => settings.save({...settings.read(), engine:"cosy"}))
  const python = process.platform === "win32" ? "Scripts/python.exe" : "bin/python"
  for (const [file, data] of [["cosy-model/.verified", "cosy-cpu"],["cosy-inference/cosyvoice3.yaml",""],["cosy-cpu/"+python,""]]) {
    fs.mkdirSync(path.dirname(path.join(root,file)),{recursive:true})
    fs.writeFileSync(path.join(root,file),data)
  }
  fs.mkdirSync(path.join(root,"voice-lab/env",path.dirname(python)),{recursive:true})
  fs.writeFileSync(path.join(root,"voice-lab/env",python),"")
  for(const name of ["turn","moss","m5","pocket"]) fs.writeFileSync(path.join(root,"voice-lab",name+".ready"),"")
  for (const name of ["jarvis:mesh-status","jarvis:set-session-id","app:get-info","jarvis:get-session-id","jarvis:list-sessions","voice-services:get-status","llm:get-config","tts:get-config"]) {
    ipcMain.handle(name,()=>null)
  }
  ipcMain.handle("backend:get-config", () => ({ streamingVoice:true,localSpeech:true,bridgeManaged:true,asrMode:"cloud",ttsMode:"cloud",llmModel:"deepseek-v4-flash" }))
  ipcMain.handle("speech:get", settings.read)
  ipcMain.handle("speech:save", (_, values) => settings.save(values))
  const win = new BrowserWindow({width:1080,height:850,show:false,webPreferences:{preload:path.resolve(__dirname,"../preload.js"),offscreen:true,backgroundThrottling:false}})
  win.webContents.on("paint",()=>{})
  const js = code => win.webContents.executeJavaScript(code, true)
  async function click(sel) {
    const point = await js('(()=>{const el='+sel+'; if(!el) throw Error("control unavailable"); el.scrollIntoView({block:"nearest"});const r=el.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()')
    for (const type of ["mouseMove","mouseDown","mouseUp"]) win.webContents.sendInputEvent({...point,type,button:"left",clickCount:1})
    await delay(450)
  }
  try {
    await win.loadFile(path.resolve(__dirname,"../renderer-react/dist/index.html"))
    await delay(700)
    const pointer = () => js("window.__whisperaVisual.getPointerState()")
    for (const [x,y,axis,sign] of [[5,400,"x",-1],[1060,400,"x",1],[540,75,"y",-1],[540,790,"y",1]]) {
      await js("window.dispatchEvent(new PointerEvent('pointermove',{clientX:"+x+",clientY:"+y+"}))")
      await delay(360)
      assert.ok((await pointer())[axis]*sign>.43, "eye direction "+axis+sign)
    }
    win.webContents.send("character:pointer", {x:-620,y:450})
    await delay(360)
    assert.ok((await pointer()).x<-.65, "native position outside window")
    await click('document.querySelector("button[aria-label=快捷控制]")')
    await click('document.querySelector(".island-quick [role=switch]")')
    assert.equal((await pointer()).enabled,false)
    await click('document.querySelector(".island-quick [role=switch]")')
    assert.equal((await pointer()).enabled,true)
    await click('document.querySelector(".mode-picker button:nth-child(2)")')
    assert.equal(settings.read().mode,"full")
    await click('document.querySelector("button[aria-label=文字对话]")')
    assert.equal(await js('document.activeElement.getAttribute("aria-label")'),"输入消息")
    await click('document.querySelector("button[aria-label=收起灵动岛]")')
    await click('document.querySelector("button[aria-label=设置]")')
    console.log("PASS pointer tracking, native IPC, control panel, chat and mode")
    await click('Array.from(document.querySelectorAll("[role=tab]")).find(x=>x.textContent.includes("模型与语音"))')
    const select = async (name, item) => {
      await click('document.querySelector("[aria-label='+name+']")')
      await click('Array.from(document.querySelectorAll("[role=option]")).find(x=>x.textContent.includes("'+item+'"))')
    }
    await select("合成引擎","豆包")
    await select("语气","温柔")
    await select("对话方式","轮流说话")
    assert.equal(settings.read().engine,"doubao")
    assert.equal(settings.read().style,"warm")
    assert.equal(settings.read().mode,"half")
    await select("合成引擎","千问")
    assert.equal(settings.read().engine,"qwen-live")
    await select("合成引擎","CosyVoice")
    assert.equal(settings.read().engine,"cosy")
    for(const [id,label] of [["moss","MOSS"],["m5","M5-TTS"],["pocket","Pocket"]]){
      await select("合成引擎",label)
      assert.equal(settings.read().engine,id)
    }
    await select("合成引擎","MeloTTS")
    assert.equal(settings.read().engine,"melo")
    assert.ok(!fs.readFileSync(path.join(root,"speech.json"),"utf8").includes("test"))
    console.log("PASS engine, style, mode, persistence, missing model, no credentials in settings")
  } catch(e) {
    console.error(e.message)
    console.log(await js("document.body.innerText.slice(-380)"))
    app.exit(1)
  } finally {app.quit()}
})
