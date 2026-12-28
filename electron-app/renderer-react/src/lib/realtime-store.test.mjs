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
