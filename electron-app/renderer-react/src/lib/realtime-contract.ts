export type RealtimeErrorCode =
  | "content_filter"
  | "timeout"
  | "transport"
  | "upstream"
  | "empty_response"
  | "asr"
  | "tts"
  | "unknown"

export type RealtimeError = {
  code: RealtimeErrorCode
  message: string
  retryable: boolean
}

type RealtimeEvent = Record<string, unknown>

const ERROR_MESSAGES: Record<RealtimeErrorCode, string> = {
  content_filter: "模型拒绝了这次请求，可能触发了内容安全策略。请换一种说法，或切换到新会话。",
  timeout: "模型响应超时，本次请求已结束。请重试，或先切换到新会话。",
  transport: "模型连接中断，本次请求已结束。请检查网络后重试。",
  upstream: "模型服务暂时不可用，本次请求已结束。请稍后重试。",
  empty_response: "模型没有返回可播报文本，本次请求已结束。",
  asr: "语音识别失败，本次请求已结束。",
  tts: "语音播报失败，文本回应仍可能已经生成。",
  unknown: "实时服务返回了一个未分类错误。",
}

const RETRYABLE_CODES = new Set<RealtimeErrorCode>([
  "timeout",
  "transport",
  "upstream",
  "empty_response",
  "asr",
  "tts",
  "unknown",
])

function textValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : ""
}

function errorCodeValue(value: unknown): RealtimeErrorCode | null {
  const code = textValue(value).toLowerCase()
  if (code === "content_filter" || code === "content-filter") return "content_filter"
  if (code === "timeout" || code === "timed_out" || code === "timed-out") return "timeout"
  if (code === "transport" || code === "transport_error" || code === "connection") return "transport"
  if (code === "upstream" || code === "upstream_error" || code === "server_error") return "upstream"
  if (code === "empty_response" || code === "empty-response") return "empty_response"
  if (code === "asr" || code === "asr_error") return "asr"
  if (code === "tts" || code === "tts_error") return "tts"
  if (code === "unknown") return "unknown"
  return null
}

function rawErrorText(event: RealtimeEvent): string {
  for (const value of [event.message, event.error, event.detail]) {
    const direct = textValue(value)
    if (direct) return direct
    if (value && typeof value === "object") {
      const nested = value as Record<string, unknown>
      const message = textValue(nested.message) || textValue(nested.error) || textValue(nested.detail)
      if (message) return message
    }
  }
  return ""
}

export function normalizeRealtimeError(event: RealtimeEvent): RealtimeError {
  const raw = rawErrorText(event)
  const type = textValue(event.type).toLowerCase()
  const nestedError = event.error && typeof event.error === "object"
    ? event.error as Record<string, unknown>
    : null
  const explicitCode = errorCodeValue(event.code)
    || errorCodeValue(event.error_code)
    || errorCodeValue(nestedError?.code)
    || errorCodeValue(nestedError?.error_code)
  const lower = raw.toLowerCase()
  const code = explicitCode
    || (type === "asr.error" ? "asr" : null)
    || (type === "assistant.audio.error" ? "tts" : null)
    || (lower.includes("content_filter") || lower.includes("finish_reason: content_filter") ? "content_filter" : null)
    || (lower.includes("timeout") || lower.includes("timed out") || raw.includes("超时") ? "timeout" : null)
    || (lower.includes("connection") || lower.includes("network") || lower.includes("socket") ? "transport" : null)
    || (lower.includes("upstream") || /\b50[0-4]\b/.test(lower) ? "upstream" : null)
    || (type === "assistant.error" && lower.includes("no speakable") ? "empty_response" : null)
    || "unknown"

  return {
    code,
    message: ERROR_MESSAGES[code],
    retryable: RETRYABLE_CODES.has(code),
  }
}

export function assistantRequestId(event: RealtimeEvent): string | null {
  const value = textValue(event.assistant_request_id) || textValue(event.request_id)
  return value || null
}

export function isBusyRealtimeError(event: RealtimeEvent): boolean {
  return textValue(event.message).toLowerCase().includes("assistant request is still running")
}
