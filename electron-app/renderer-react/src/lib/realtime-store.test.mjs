import assert from "node:assert/strict"
import test from "node:test"
import { realtimeStore as store } from "./realtime-store.ts"

const emit = (type, extra = {}) => store.handleMessage({ type, ...extra })
const sent = []
store.ws = { readyState: WebSocket.OPEN, send: data => sent.push(JSON.parse(data)) }

test("empty transcript releases text input, even with both legacy and new events", () => {
  emit("session.ready")
  emit("asr.started")
  emit("asr.ignored")
  emit("asr.completed", { text: "" })
  emit("user_text", { text: "" })
  assert.equal(store.getSnapshot().phase, "listening")
  assert.equal(store.getSnapshot().messages.length, 0)
  assert.equal(store.sendText("不要播放音乐"), true)
  const request_id = sent.at(-1).request_id
  emit("assistant.started", {request_id})
  emit("assistant.delta", {request_id, text: "截图失败，无法播放音乐"})
  assert.equal(store.getSnapshot().messages.at(-1).tool, undefined)
  globalThis.window = { dispatchEvent() {} }
  emit("visual.state", {assistant_request_id: "stale", source: "netease_music", phase: "completed"})
  assert.equal(store.getSnapshot().messages.at(-1).tool, undefined)
  emit("visual.state", {assistant_request_id: request_id, source: "netease_music", phase: "error"})
  assert.equal(store.getSnapshot().messages.at(-1).tool.status, "调用失败")
  emit("assistant.completed", {request_id})
})

test("partial transcription is replaced and never submitted to the agent by the renderer", () => {
  const count = store.getSnapshot().messages.length
  const requests = sent.length
  emit("asr.partial", {text:"一"})
  emit("asr.partial", {text:"一二"})
  emit("asr.started")
  emit("asr.completed", {text:"一二三"})
  emit("user_text", {text:"一二三"})
  assert.equal(store.getSnapshot().messages.length, count + 1)
  assert.equal(store.getSnapshot().messages.at(-1).text, "一二三")
  assert.equal(sent.length, requests)
})

test("an interrupted chunk cannot resume after asynchronous playback init", async () => {
  store.ensurePlayback = async () => {}
  store.playbackContext = {currentTime:0, createBuffer: () => assert.fail("stale playback")}
  const playing = store.playChunk("AAAAAA==", 24000, "stale")
  store.stopPlayback()
  await playing
})

test("voice barge-in silences scheduled audio without a second server abort", () => {
  const stopped = []
  store.playbackSources.add({ stop: () => stopped.push(true) })
  const before = sent.length
  emit("vad", { speaking:true, auto_interrupt:true })
  assert.equal(stopped.length, 1)
  assert.equal(store.playbackSources.size, 0)
  assert.deepEqual(sent.slice(before), [{ type: "playback.state", active: false }])
  assert.equal(store.getSnapshot().phase, "listening")
})

test("a brief gap between packets keeps the same playback and interrupt state", async () => {
  const before = sent.length
  const sources = []
  store.currentAssistantId = "speaking-test"
  store.speechEndAt = performance.now()
  store.ensurePlayback = async () => {}
  store.playbackContext = {
    currentTime: 0,
    createBuffer: () => ({ copyToChannel() {}, duration: .08 }),
    createBufferSource() {
      const source = { start() {}, stop() {}, connect() {} }
      sources.push(source)
      return source
    }
  }
  for (let i = 0; i < 2; i++) {
    await store.playChunk("AAAAAA==", 24000, "stream")
    sources[i].onended()
    assert.equal(store.getSnapshot().phase, "speaking")
  }
  store.stopPlayback()
  store.currentAssistantId = null
  assert.equal(store.playbackGap, null)
  const events = sent.slice(before)
  assert.equal(events.filter(msg => msg.type === "playback.scheduled").length, 1)
  assert.deepEqual(events.filter(msg => msg.type !== "playback.scheduled"), [
    { type: "playback.state", active: true },
    { type: "playback.state", active: false }
  ])
})

test("two hands-free turns retain listening without a second microphone click", () => {
  store.update({micReady:true, sleeping:false})
  const before=store.getSnapshot().messages.length
  for (const i of [1,2]) {
    const request_id="handsfree-"+i
    emit("asr.started")
    emit("asr.completed",{text:"问题"+i})
    emit("assistant.started",{request_id})
    emit("assistant.delta",{request_id,text:"答复"+i})
    emit("assistant.completed",{request_id})
    assert.equal(store.getSnapshot().micReady,true)
    assert.equal(store.getSnapshot().phase,"listening")
  }
  assert.deepEqual(store.getSnapshot().messages.slice(before).map(m=>m.text),["问题1","答复1","问题2","答复2"])
})

test("text can finish before speech, stop preserves text and ignores an old acknowledgement", () => {
  assert.ok(store.sendText("原问题"))
  const request_id=sent.at(-1).request_id
  emit("assistant.started",{request_id})
  emit("assistant.delta",{request_id,text:"先前的答复"})
  emit("assistant.text.completed",{request_id})
  assert.equal(store.getSnapshot().messages.at(-1).streaming,false)
  store.interrupt()
  emit("interrupt.ack",{request_id:"old"})
  assert.equal(store.getSnapshot().interrupting,true)
  emit("interrupt.ack",{request_id})
  assert.equal(store.getSnapshot().interrupting,false)
  emit("assistant.completed",{request_id,text:"late"})
  assert.equal(store.getSnapshot().messages.at(-1).text,"先前的答复")
})

test("editing the last question keeps the original exchange and does not delete older messages", () => {
  const initial=store.getSnapshot().messages
  const id=initial.at(-2).id
  assert.ok(store.sendText("改后的问题",id))
  const request_id=sent.at(-1).request_id
  emit("assistant.started",{request_id})
  emit("assistant.completed",{request_id,text:"新答案"})
  const after=store.getSnapshot().messages
  assert.equal(after.length,initial.length)
  assert.deepEqual(after.at(-2).revisions,[{question:"原问题",answer:"先前的答复"}])
  assert.ok(store.sendText("补充问题",initial[0].id))
  emit("assistant.completed",{request_id:sent.at(-1).request_id,text:"补充答复"})
  assert.equal(store.getSnapshot().messages.length,initial.length+2)
})

test("missing audio end callback is released by the playback clock", async () => {
  assert.ok(store.sendText("音频"))
  const request_id=sent.at(-1).request_id
  emit("assistant.started",{request_id})
  store.playbackContext.state="running"
  await store.playChunk("AAAAAA==",24000,request_id)
  emit("assistant.completed",{request_id,text:"播完了"})
  assert.equal(store.getSnapshot().phase,"speaking")
  store.playbackContext.currentTime=5
  await new Promise(resolve=>setTimeout(resolve,480))
  assert.equal(store.getSnapshot().phase,"listening")
  assert.equal(store.playbackSources.size,0)
})

test("stop recovers if the server never acknowledges", async () => {
  assert.ok(store.sendText("中断"))
  const request_id=sent.at(-1).request_id
  store.interrupt()
  await new Promise(resolve=>setTimeout(resolve,1300))
  assert.equal(store.getSnapshot().interrupting,false)
  assert.ok(store.sendText("下一轮"))
  emit("assistant.delta",{request_id,text:"过期"})
  emit("assistant.completed",{request_id:sent.at(-1).request_id,text:"已恢复"})
  assert.equal(store.getSnapshot().messages.at(-1).text,"已恢复")
})

test("paired snapshots merge by turn, never replay voice, and forget old pages",()=>{
  const turn=seq=>({seq,id:String(seq),question:"Q"+seq,answer:"A"+seq,phase:"done",tasks:[]})
  const initial=sent.length
  store.update({phase:"idle"})
  store.syncCenter({flow:{generation:1,before:20,turns:[turn(20)]}})
  store.addPage({generation:1,turns:[turn(19)]})
  store.syncCenter({flow:{generation:1,turns:[turn(20),turn(21)]}})
  assert.deepEqual(store.getSnapshot().messages.map(m=>m.text),["Q19","A19","Q20","A20","Q21","A21"])
  assert.equal(sent.length,initial)
  store.syncCenter({flow:{generation:2,turns:[]}})
  store.addPage({generation:1,turns:[turn(19)]})
  assert.equal(store.getSnapshot().messages.length,0)
})

test("muting releases continuous recognition and preparing a hold never reopens the mic",async()=>{
  const saved=store.ws
  const messages=[]
  store.ws={readyState:WebSocket.OPEN,send:data=>messages.push(JSON.parse(data))}
  try{
    store.update({micReady:true})
    store.prepareHold()
    assert.equal(messages.length,0)
    await store.muteMicrophone()
    store.prepareHold()
    assert.deepEqual(messages,[{type:"capture.mode",mode:"hold"},{type:"capture.prepare"}])
    assert.equal(store.getSnapshot().micReady,false)
  }finally{store.ws=saved}
})

test("typed desktop turns use the active session immediately while voice is offline", () => {
  const original=store.ws, ipc=[]
  const desktop=window.desktopApp
  try {
    store.ws=null
    store.update({connection:"offline",sessionId:"jarvis-direct",phase:"idle",backend:{textOnly:false}})
    window.desktopApp={textPrompt:m=>ipc.push(m),startVoiceServices:()=>assert.fail("voice boot")}
    assert.equal(store.sendText("直接发文字"),true)
    assert.equal(ipc.length,1)
    const {request_id,session_id}=ipc[0]
    assert.equal(session_id,"jarvis-direct")
    emit("assistant.started",{request_id})
    emit("assistant.delta",{request_id,text:"已经收到"})
    emit("assistant.completed",{request_id,text:"已经收到"})
    assert.equal(store.getSnapshot().messages.at(-1).text,"已经收到")
    assert.equal(store.sendText("第二条"),true)
    store.ws=original
    store.interrupt()
    assert.equal(ipc.at(-1).type,"interrupt")
    assert.equal(ipc.at(-1).request_id,ipc[1].request_id)
    emit("interrupt.ack",{request_id:ipc[1].request_id})
  } finally {
    store.ws=original
    window.desktopApp=desktop
  }
})

test("mobile recovery clears only transient link failures", () => {
  const online={type:"state",cloud:true,portable:true}
  store.phoneEvent({type:"error",text:"lost",linkError:true})
  assert.equal(store.getSnapshot().error,"lost")
  store.phoneEvent(online)
  assert.equal(store.getSnapshot().error,"")
  store.phoneEvent({type:"error",text:"model"})
  store.phoneEvent(online)
  assert.equal(store.getSnapshot().error,"model")
})
