import assert from "node:assert/strict"
import test from "node:test"

import {
  assistantRequestId,
  isBusyRealtimeError,
  normalizeRealtimeError,
} from "./realtime-contract.ts"

test("normalizes content filtering as a terminal non-retryable error", () => {
  const result = normalizeRealtimeError({
    type: "assistant.error",
    message: "Provider finish_reason: content_filter",
  })

  assert.equal(result.code, "content_filter")
  assert.equal(result.retryable, false)
  assert.match(result.message, /安全策略/)
})

test("normalizes timeout and upstream failures as retryable", () => {
  assert.deepEqual(normalizeRealtimeError({ type: "assistant.error", message: "Request timed out." }).code, "timeout")
  assert.equal(normalizeRealtimeError({ type: "assistant.error", message: "500: Upstream Response Error" }).code, "upstream")
  assert.equal(normalizeRealtimeError({ type: "error", code: "transport_error" }).code, "transport")
})

test("uses event types for media-specific errors", () => {
  assert.equal(normalizeRealtimeError({ type: "asr.error", message: "provider unavailable" }).code, "asr")
  assert.equal(normalizeRealtimeError({ type: "assistant.audio.error", message: "decoder failed" }).code, "tts")
  assert.equal(normalizeRealtimeError({ type: "assistant.error", error: { code: "timeout", message: "late" } }).code, "timeout")
})

test("extracts request ids and recognizes backend busy errors", () => {
  assert.equal(assistantRequestId({ assistant_request_id: "req-1" }), "req-1")
  assert.equal(assistantRequestId({ request_id: "req-2" }), "req-2")
  assert.equal(isBusyRealtimeError({ message: "assistant request is still running" }), true)
  assert.equal(isBusyRealtimeError({ message: "other error" }), false)
})

test("keeps a locally interrupted turn gated until its terminal event", async () => {
  const previousWebSocket = globalThis.WebSocket
  globalThis.WebSocket = { OPEN: 1 }
  const { realtimeStore } = await import("./realtime-store.ts")
  const sent = []
  realtimeStore.ws = {
    readyState: 1,
    send(value) {
      sent.push(JSON.parse(value))
    },
    close() {},
  }

  try {
    realtimeStore.handleMessage({ type: "assistant.started", request_id: "turn-1" })
    realtimeStore.handleMessage({ type: "assistant.delta", request_id: "turn-1", text: "半句" })
    realtimeStore.interrupt()

    const interrupted = realtimeStore.getSnapshot()
    assert.equal(interrupted.interrupting, true)
    assert.equal(interrupted.messages.length, 1)
    assert.equal(interrupted.messages[0].streaming, false)

    realtimeStore.handleMessage({ type: "assistant.started", request_id: "turn-2" })
    assert.equal(realtimeStore.getSnapshot().messages.length, 1)

    realtimeStore.handleMessage({ type: "assistant.error", request_id: "turn-1", code: "transport" })
    assert.equal(realtimeStore.getSnapshot().interrupting, false)
    assert.equal(realtimeStore.getSnapshot().error, "")

    realtimeStore.handleMessage({ type: "assistant.started", request_id: "turn-2" })
    realtimeStore.handleMessage({ type: "assistant.completed", request_id: "turn-2", text: "新的回合" })
    assert.equal(realtimeStore.getSnapshot().messages.length, 2)
    assert.equal(realtimeStore.getSnapshot().messages[1].text, "新的回合")
    assert.deepEqual(sent.at(-1), { type: "interrupt", request_id: "turn-1" })
  } finally {
    await realtimeStore.shutdownRenderer()
    globalThis.WebSocket = previousWebSocket
  }
})
