const els = {
  minBtn: document.getElementById("minBtn"),
  maxBtn: document.getElementById("maxBtn"),
  closeBtn: document.getElementById("closeBtn"),
  connectBtn: document.getElementById("connectBtn"),
  disconnectBtn: document.getElementById("disconnectBtn"),
  clearContextBtn: document.getElementById("clearContextBtn"),
  backendState: document.getElementById("backendState"),
  orb: document.getElementById("orb"),
  orbCaption: document.getElementById("orbCaption"),
  flowListening: document.getElementById("flowListening"),
  flowSpeechEnd: document.getElementById("flowSpeechEnd"),
  flowAsr: document.getElementById("flowAsr"),
  flowLlm: document.getElementById("flowLlm"),
  userStage: document.getElementById("userStage"),
  assistantStage: document.getElementById("assistantStage"),
  conversationScroll: document.getElementById("conversationScroll"),
  httpBase: document.getElementById("httpBase"),
  wsUrl: document.getElementById("wsUrl"),
  appVersion: document.getElementById("appVersion"),
  bridgeBase: document.getElementById("bridgeBase"),
  runtimeModel: document.getElementById("runtimeModel"),
  detectResourcesBtn: document.getElementById("detectResourcesBtn"),
  resourceLlamaState: document.getElementById("resourceLlamaState"),
  resourceGgufState: document.getElementById("resourceGgufState"),
  resourceAsrState: document.getElementById("resourceAsrState"),
  resourceTtsState: document.getElementById("resourceTtsState"),
  resourceHint: document.getElementById("resourceHint"),
  sleepStateBadge: document.getElementById("sleepStateBadge"),
  wakeWordHint: document.getElementById("wakeWordHint"),
  sleepWakeBtn: document.getElementById("sleepWakeBtn"),
  sleepWakeLabel: document.getElementById("sleepWakeLabel"),
  pointerFollowToggle: document.getElementById("pointerFollowToggle"),
  pointerFollowBadge: document.getElementById("pointerFollowBadge"),
  eventLog: document.getElementById("eventLog"),
  clearLogBtn: document.getElementById("clearLogBtn"),
  logFilterButtons: [...document.querySelectorAll("[data-log-filter]")],
  logCaptureToggle: document.getElementById("logCaptureToggle"),
  logCaptureHint: document.getElementById("logCaptureHint"),
  openServiceLogsBtn: document.getElementById("openServiceLogsBtn"),
  extensionCatalog: document.getElementById("extensionCatalog"),
  sessionSelect: document.getElementById("sessionSelect"),
  sessionNameInput: document.getElementById("sessionNameInput"),
  sessionRenameBtn: document.getElementById("sessionRenameBtn"),
  sessionNewBtn: document.getElementById("sessionNewBtn"),
  sessionRebaseBtn: document.getElementById("sessionRebaseBtn"),
  sessionManagerHint: document.getElementById("sessionManagerHint"),
  sessionStateBadge: document.getElementById("sessionStateBadge"),
  backgroundTasks: document.getElementById("backgroundTasks"),
  backgroundTaskList: document.getElementById("backgroundTaskList"),
  taskConnectionState: document.getElementById("taskConnectionState"),
  llmModeLocalBtn: document.getElementById("llmModeLocalBtn"),
  llmModeApiBtn: document.getElementById("llmModeApiBtn"),
  llmLocalPanel: document.getElementById("llmLocalPanel"),
  llmApiPanel: document.getElementById("llmApiPanel"),
  llmModelPath: document.getElementById("llmModelPath"),
  browseModelBtn: document.getElementById("browseModelBtn"),
  llmModelInfo: document.getElementById("llmModelInfo"),
  llmModelName: document.getElementById("llmModelName"),
  llmModelSize: document.getElementById("llmModelSize"),
  llmApiBaseUrl: document.getElementById("llmApiBaseUrl"),
  llmApiKey: document.getElementById("llmApiKey"),
  llmApiModel: document.getElementById("llmApiModel"),
  applyLlmBtn: document.getElementById("applyLlmBtn"),
  llmStatus: document.getElementById("llmStatus"),
  llmRuntimeHint: document.getElementById("llmRuntimeHint"),
  ttsModelVersion: document.getElementById("ttsModelVersion"),
  ttsLoraSelect: document.getElementById("ttsLoraSelect"),
  refreshLoraBtn: document.getElementById("refreshLoraBtn"),
  promptAudioPath: document.getElementById("promptAudioPath"),
  browseAudioBtn: document.getElementById("browseAudioBtn"),
  promptText: document.getElementById("promptText"),
  ttsCfgValue: document.getElementById("ttsCfgValue"),
  ttsInferenceTimesteps: document.getElementById("ttsInferenceTimesteps"),
  ttsSeed: document.getElementById("ttsSeed"),
  applyTtsBtn: document.getElementById("applyTtsBtn"),
  ttsStatus: document.getElementById("ttsStatus"),
  ttsRuntimeTitle: document.getElementById("ttsRuntimeTitle"),
  ttsRuntimeHint: document.getElementById("ttsRuntimeHint"),
  assetsRootPath: document.getElementById("assetsRootPath"),
  browseAssetsRootBtn: document.getElementById("browseAssetsRootBtn"),
  resetAssetsRootBtn: document.getElementById("resetAssetsRootBtn"),
  assetsRootStatus: document.getElementById("assetsRootStatus"),
  toolPanel: document.getElementById("toolPanel"),
  toolTabs: [...document.querySelectorAll("[data-panel-target]")],
  toolViews: [...document.querySelectorAll("[data-panel-view]")],
  textComposer: document.getElementById("textComposer"),
  textPromptInput: document.getElementById("textPromptInput"),
  sendTextBtn: document.getElementById("sendTextBtn")
};

const DEFAULT_TEXT_PLACEHOLDER = "输入消息，或直接说话…";
const OFFLINE_TEXT_PLACEHOLDER = "请先启动服务";
const TEXT_STARTUP_PLACEHOLDER_FRAMES = ["正在启动", "正在启动.", "正在启动..", "正在启动..."];
const PERSISTENT_SESSION_STORAGE_KEY = "jarvis.realtime.session-id";
const REALTIME_CAPTURE_SAMPLE_RATE = 16000;
const MAX_VISIBLE_CONVERSATION_MESSAGES = 120;
const REALTIME_RESPONSE_TIMEOUT_MS = 90000;
const MAX_SETTLED_REALTIME_REQUEST_IDS = 64;
const VISUAL_OVERRIDE_PREEMPT_MODES = new Set([
  "listening", "receiving", "dictating", "speaking", "waking", "sleeping", "stopping", "error"
]);

function getPersistentSessionId() {
  const stored = window.localStorage.getItem(PERSISTENT_SESSION_STORAGE_KEY);
  if (stored && /^jarvis-[a-f0-9-]{36}$/i.test(stored)) {
    void window.desktopApp.setJarvisSessionId?.(stored);
    return stored;
  }
  const sessionId = `jarvis-${window.crypto.randomUUID()}`;
  window.localStorage.setItem(PERSISTENT_SESSION_STORAGE_KEY, sessionId);
  void window.desktopApp.setJarvisSessionId?.(sessionId);
  return sessionId;
}

function setPersistentSessionId(sessionId) {
  const normalized = String(sessionId || "").trim();
  if (!/^jarvis-[A-Za-z0-9._-]+$/.test(normalized)) throw new Error("无效的会话 ID");
  window.localStorage.setItem(PERSISTENT_SESSION_STORAGE_KEY, normalized);
  void window.desktopApp.setJarvisSessionId?.(normalized);
  return normalized;
}

function makeRealtimeRequestId(prefix = "legacy") {
  const randomId = window.crypto?.randomUUID?.() || Math.random().toString(36).slice(2);
  return `${prefix}-${randomId}`;
}

const state = {
  ws: null,
  micStream: null,
  micContext: null,
  micSource: null,
  micProcessor: null,
  playbackContext: null,
  playbackAnalyser: null,
  playbackNextTime: 0,
  playbackSources: new Set(),
  assistantTurnCompleted: false,
  phase: "idle",
  sleeping: false,
  speechActive: false,
  serviceBusy: false,
  sessionMode: "idle",
  sessionReady: false,
  textInputEnabled: false,
  textInputLoading: false,
  autoStartPending: false,
  textPlaceholderTimer: null,
  textPlaceholderFrame: 0,
  activeToolPanel: null,
  conversationMessages: [],
  nextMessageId: 1,
  currentUserMessageId: null,
  currentAssistantMessageId: null,
  pendingTextRequest: null,
  pendingTextRetryTimer: null,
  textInterruptPending: false,
  realtimeResponseTimer: null,
  realtimeResponseRequestId: null,
  realtimeResponseActive: false,
  settledRealtimeRequestIds: new Set(),
  textInputComposing: false,
  backend: {
    httpBase: "",
    wsUrl: "",
    bridgeUrl: "",
    asrMode: "cloud",
    ttsMode: "cloud",
    bridgeManaged: false,
    llmMode: "local",
    llmModel: "",
    wakeWordPhrase: "小爱同学",
    assistantName: "实时语音助手"
  },
  llm: {
    mode: "api",
    modelPath: null,
    modelName: null,
    modelSize: null,
    api: {
      baseUrl: "",
      apiKey: "",
      model: ""
    }
  },
  resourceStatus: null,
  extensionCatalog: null,
  tasks: [],
  taskEventAbortController: null,
  taskReconnectTimer: null,
  taskReconnectAttempt: 0,
  taskStreamGeneration: 0,
  taskEventBridgeUrl: "",
  sessions: [],
  logFilter: "important",
  logEntries: [],
  lastVadLog: null,
  logCaptureEnabled: false,
  serviceLogsDir: "",
  turnCaptureDir: "",
  ttsOptions: {
    model_version: "1.5",
    lora_selection: null,
    prompt_audio_path: null,
    prompt_text: null,
    cfg_value: 2.0,
    inference_timesteps: 10,
    seed: -1
  },
  visual: {
    baseMode: "idle",
    baseCaption: "",
    overrideTimer: null,
    overrideToken: 0,
    overridePriority: -1,
    overrideSource: ""
  }
};

function renderSessionOptions() {
  if (!els.sessionSelect) return;
  const selected = getPersistentSessionId();
  els.sessionSelect.replaceChildren();
  for (const session of state.sessions) {
    const option = document.createElement("option");
    option.value = session.sessionId;
    option.textContent = session.sessionName || session.sessionId;
    option.selected = session.sessionId === selected;
    els.sessionSelect.appendChild(option);
  }
  if (!state.sessions.some((session) => session.sessionId === selected)) {
    const option = document.createElement("option");
    option.value = selected;
    option.textContent = selected;
    option.selected = true;
    els.sessionSelect.appendChild(option);
  }
  enhanceNativeSelect(els.sessionSelect);
}

async function loadSessions() {
  if (!state.backend.bridgeUrl || !els.sessionSelect) return;
  try {
    const response = await extensionFetch("/v1/sessions");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    state.sessions = Array.isArray(payload?.sessions) ? payload.sessions : [];
    renderSessionOptions();
  } catch (error) {
    if (els.sessionManagerHint) els.sessionManagerHint.textContent = `会话列表暂不可用：${String(error.message || error)}`;
  }
}

async function switchPersistentSession(sessionId) {
  const next = setPersistentSessionId(sessionId);
  const wasVoice = isVoiceSessionActive();
  clearPendingTextRequest();
  if (state.ws) await closeRealtimeSocket();
  clearConversation();
  if (els.sessionManagerHint) els.sessionManagerHint.textContent = "已切换上下文，正在重新连接…";
  if (wasVoice) await connectRealtime({ withMicrophone: true });
  else if (state.backend.wsUrl) await connectRealtime({ withMicrophone: false });
  void loadTaskSnapshot();
  if (els.sessionManagerHint) els.sessionManagerHint.textContent = `当前会话：${next}`;
}

async function createPersistentSession() {
  if (!state.backend.bridgeUrl) return;
  try {
    const response = await extensionFetch("/v1/sessions", { method: "POST" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    await loadSessions();
    await switchPersistentSession(payload.session.sessionId);
  } catch (error) {
    if (els.sessionManagerHint) els.sessionManagerHint.textContent = `新建会话失败：${String(error.message || error)}`;
  }
}

async function renamePersistentSession() {
  const name = String(els.sessionNameInput?.value || "").trim();
  if (!name || !state.backend.bridgeUrl) return;
  try {
    const sessionId = encodeURIComponent(getPersistentSessionId());
    const response = await extensionFetch(`/v1/sessions/${sessionId}`, {
      method: "PATCH",
      body: JSON.stringify({ name })
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    els.sessionNameInput.value = "";
    await loadSessions();
    if (els.sessionManagerHint) els.sessionManagerHint.textContent = "会话名称已更新。";
  } catch (error) {
    if (els.sessionManagerHint) els.sessionManagerHint.textContent = `重命名失败：${String(error.message || error)}`;
  }
}

async function rebasePersistentSession() {
  if (!state.backend.bridgeUrl) return;
  if (!window.confirm("这会保留旧会话文件，并为当前会话建立新的上下文根。继续吗？")) return;
  try {
    const wasVoice = isVoiceSessionActive();
    const sessionId = encodeURIComponent(getPersistentSessionId());
    const response = await extensionFetch(`/v1/sessions/${sessionId}/rebase`, { method: "POST" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (state.ws) await closeRealtimeSocket();
    clearConversation();
    await loadSessions();
    if (wasVoice) await connectRealtime({ withMicrophone: true });
    if (els.sessionManagerHint) els.sessionManagerHint.textContent = "上下文已重建，旧会话已保留为归档文件。";
  } catch (error) {
    if (els.sessionManagerHint) els.sessionManagerHint.textContent = `重建上下文失败：${String(error.message || error)}`;
  }
}

function setActiveToolPanel(panelName) {
  const nextPanel = state.activeToolPanel === panelName ? null : panelName;
  state.activeToolPanel = nextPanel;
  els.toolPanel.classList.toggle("tool-panel--hidden", !nextPanel);

  for (const tab of els.toolTabs) {
    const isActive = Boolean(nextPanel && tab.dataset.panelTarget === nextPanel);
    tab.classList.toggle("is-active", isActive);
    tab.setAttribute("aria-pressed", String(isActive));
  }

  for (const view of els.toolViews) {
    view.hidden = !nextPanel || view.dataset.panelView !== nextPanel;
  }
}

function isRealtimeSocketOpen() {
  return Boolean(state.ws && state.ws.readyState === WebSocket.OPEN);
}

function isVoiceSessionActive() {
  return state.sessionMode === "voice";
}

function hasActiveTurn() {
  return (
    state.speechActive ||
    state.playbackSources.size > 0 ||
    state.phase === "speech-ended" ||
    state.phase === "asr" ||
    state.phase === "llm"
  );
}

function getReadyTurnPhase() {
  return isVoiceSessionActive() ? "listening" : "idle";
}

function getReadyOrbMode() {
  return isVoiceSessionActive() ? "listening" : "live";
}

function getReadyOrbMessage() {
  return isVoiceSessionActive()
    ? "实时通道已连接，麦克风正在守候。"
    : "实时通道已连接，可以输入文字。";
}

function applyPointerFollowPreference(enabled) {
  const next = Boolean(enabled);
  try {
    window.localStorage.setItem("jarvis.pointerFollow", String(next));
  } catch (_) {
    // Local preference storage is optional in the native shell.
  }
  const visual = window.__whisperaVisual;
  if (visual?.setPointerFollow) {
    visual.setPointerFollow(next);
  }
  if (els.pointerFollowToggle) {
    els.pointerFollowToggle.checked = next;
  }
  if (els.pointerFollowBadge) {
    els.pointerFollowBadge.textContent = next ? "已开启" : "已关闭";
    els.pointerFollowBadge.className = `resource-badge ${next ? "resource-badge--ok" : "resource-badge--warn"}`;
  }
}

function restorePointerFollowPreference() {
  let enabled = true;
  try {
    enabled = window.localStorage.getItem("jarvis.pointerFollow") !== "false";
  } catch (_) {
    // Use the default when local storage is unavailable.
  }
  applyPointerFollowPreference(enabled);
}

function settleAssistantVisualAfterPlayback() {
  if (!state.assistantTurnCompleted || state.playbackSources.size > 0) {
    return;
  }
  setConversationStage("assistant", "Done", "done");
  setOrbMode(getReadyOrbMode(), "播报完成，等你继续说。 ");
}

function rememberRealtimeRequestId(requestId) {
  const normalized = String(requestId || "").trim();
  if (!normalized) return;
  state.settledRealtimeRequestIds.add(normalized);
  if (state.settledRealtimeRequestIds.size <= MAX_SETTLED_REALTIME_REQUEST_IDS) return;
  const oldest = state.settledRealtimeRequestIds.values().next().value;
  if (oldest) state.settledRealtimeRequestIds.delete(oldest);
}

function realtimeAssistantRequestId(message) {
  return String(message?.assistant_request_id || message?.request_id || "").trim() || null;
}

function isSettledRealtimeAssistantMessage(message) {
  const requestId = realtimeAssistantRequestId(message);
  return Boolean(requestId && state.settledRealtimeRequestIds.has(requestId));
}

function isMismatchedRealtimeAssistantMessage(message) {
  const requestId = realtimeAssistantRequestId(message);
  const activeRequestId = state.realtimeResponseRequestId;
  return Boolean(activeRequestId && requestId && activeRequestId !== requestId);
}

function clearRealtimeResponseTimer() {
  if (state.realtimeResponseTimer) {
    clearTimeout(state.realtimeResponseTimer);
    state.realtimeResponseTimer = null;
  }
  state.realtimeResponseRequestId = null;
  state.realtimeResponseActive = false;
}

function startRealtimeResponseTimer(requestId = null) {
  clearRealtimeResponseTimer();
  if (requestId && state.settledRealtimeRequestIds.has(requestId)) return;
  state.realtimeResponseActive = true;
  state.realtimeResponseRequestId = requestId || null;
  state.realtimeResponseTimer = window.setTimeout(() => {
    state.realtimeResponseTimer = null;
    const request = state.realtimeResponseRequestId;
    state.realtimeResponseRequestId = null;
    if (!state.realtimeResponseActive) return;
    rememberRealtimeRequestId(request);
    if (state.pendingTextRequest?.dispatched) {
      state.pendingTextRequest.dispatched = false;
    }

    const current = getCurrentConversationMessage("assistant");
    const timeoutText = current?.text
      ? `${current.text}\n\n模型响应超时，本次请求已结束。请重试，或先切换到新会话。`
      : "模型响应超时，本次请求已结束。请重试，或先切换到新会话。";
    stopPlaybackQueue();
    setConversationText("assistant", timeoutText, "Error", "warn");
    setTurnPhase(getReadyTurnPhase());
    setBackendState("LLM Timeout", "warn");
    setOrbMode("error", "模型响应超时，本次请求已结束。 ");
    sendRealtimeJson({
      type: "interrupt",
      request_id: request || makeRealtimeRequestId("timeout")
    });
    state.textInterruptPending = false;
    updateTextComposerState();
    appendLog("assistant.timeout", {
      request_id: request,
      timeout_ms: REALTIME_RESPONSE_TIMEOUT_MS
    });
  }, REALTIME_RESPONSE_TIMEOUT_MS);
}

function clearPendingTextRetry() {
  if (state.pendingTextRetryTimer) {
    clearTimeout(state.pendingTextRetryTimer);
    state.pendingTextRetryTimer = null;
  }
}

function renderTextComposerPlaceholder() {
  if (!els.textPromptInput) {
    return;
  }
  if (state.textInputLoading) {
    const frameIndex = state.textPlaceholderFrame % TEXT_STARTUP_PLACEHOLDER_FRAMES.length;
    els.textPromptInput.placeholder = TEXT_STARTUP_PLACEHOLDER_FRAMES[frameIndex];
    return;
  }
  els.textPromptInput.placeholder = state.sessionReady ? DEFAULT_TEXT_PLACEHOLDER : OFFLINE_TEXT_PLACEHOLDER;
}

function clearTextComposerLoadingTimer() {
  if (state.textPlaceholderTimer) {
    clearInterval(state.textPlaceholderTimer);
    state.textPlaceholderTimer = null;
  }
}

function setTextComposerLoading(loading) {
  const nextLoading = Boolean(loading);
  if (state.textInputLoading === nextLoading) {
    renderTextComposerPlaceholder();
    return;
  }

  state.textInputLoading = nextLoading;
  clearTextComposerLoadingTimer();
  state.textPlaceholderFrame = 0;
  renderTextComposerPlaceholder();

  if (nextLoading) {
    state.textPlaceholderTimer = window.setInterval(() => {
      state.textPlaceholderFrame = (state.textPlaceholderFrame + 1) % TEXT_STARTUP_PLACEHOLDER_FRAMES.length;
      renderTextComposerPlaceholder();
    }, 420);
  }
}

function updateTextComposerState() {
  const hasDraft = Boolean(String(els.textPromptInput.value || "").trim());
  const isLocked = !state.textInputEnabled;
  const isBusy = state.serviceBusy || Boolean(state.pendingTextRequest) || state.textInterruptPending;
  els.textComposer.classList.toggle("text-composer--disabled", isLocked);
  els.textComposer.classList.toggle("text-composer--pending", isBusy);
  els.textComposer.classList.toggle("text-composer--live", state.sessionReady);
  els.textComposer.setAttribute("aria-disabled", String(isLocked));
  els.textComposer.setAttribute("aria-busy", String(isBusy));
  els.textPromptInput.disabled = isLocked;
  els.sendTextBtn.disabled = isLocked || !hasDraft || state.textInputComposing;
  els.sendTextBtn.setAttribute(
    "aria-label",
    isLocked
      ? "实时会话就绪后才能输入文字"
      : state.textInterruptPending
        ? "打断当前回合后发送文字"
        : state.pendingTextRequest
          ? "文字已排队"
          : "发送文字消息"
  );
  renderTextComposerPlaceholder();
}

function clearPendingTextRequest() {
  clearPendingTextRetry();
  state.pendingTextRequest = null;
  state.textInterruptPending = false;
  updateTextComposerState();
}

function restorePendingTextDraft() {
  const pending = state.pendingTextRequest;
  if (pending && !pending.dispatched && !String(els.textPromptInput.value || "").trim()) {
    els.textPromptInput.value = pending.text;
  }
  if (pending && !pending.dispatched) {
    removeConversationMessage(pending.userMessageId);
  }
  clearPendingTextRequest();
}

function queueTextRequest(text) {
  const value = String(text || "").trim();
  if (!value) {
    return null;
  }

  const existing = state.pendingTextRequest;
  let userMessageId = existing && !existing.dispatched ? existing.userMessageId : null;

  if (userMessageId) {
    updateConversationMessage(userMessageId, { text: value });
  } else {
    const message = beginConversationMessage("user", value, "Queued", "active");
    userMessageId = message.id;
  }
  state.pendingTextRequest = {
    text: value,
    userMessageId,
    dispatched: false,
    attempts: 0
  };
  setConversationStage("user", "Queued", "active");
  updateTextComposerState();
  return state.pendingTextRequest;
}

function sendRealtimeJson(payload) {
  if (!isRealtimeSocketOpen()) {
    return false;
  }
  state.ws.send(JSON.stringify(payload));
  return true;
}

function flushPendingTextRequest(reason = "direct") {
  const pending = state.pendingTextRequest;
  if (!pending || pending.dispatched) {
    updateTextComposerState();
    return false;
  }
  if (!state.sessionReady || !isRealtimeSocketOpen() || state.serviceBusy || state.textInterruptPending || hasActiveTurn()) {
    return false;
  }

  state.currentUserMessageId = pending.userMessageId;
  state.currentAssistantMessageId = null;
  pending.dispatched = true;
  pending.attempts += 1;
  pending.requestId = makeRealtimeRequestId("legacy");

  const sent = sendRealtimeJson({
    type: "text.input",
    request_id: pending.requestId,
    text: pending.text,
    tts_options: state.ttsOptions
  });

  if (!sent) {
    pending.dispatched = false;
    return false;
  }

  startRealtimeResponseTimer(pending.requestId);
  setConversationStage("user", "Done", "done");
  setOrbMode("sending", "文字已发送，等我回应。");
  appendLog("text.input.sent", {
    reason,
    attempt: pending.attempts,
    length: pending.text.length
  });
  updateTextComposerState();
  return true;
}

function schedulePendingTextFlush(reason, delayMs = 0) {
  clearPendingTextRetry();
  if (!state.pendingTextRequest) {
    updateTextComposerState();
    return;
  }
  state.pendingTextRetryTimer = window.setTimeout(() => {
    state.pendingTextRetryTimer = null;
    const sent = flushPendingTextRequest(reason);
    if (
      !sent &&
      state.pendingTextRequest &&
      !state.pendingTextRequest.dispatched &&
      !state.textInterruptPending &&
      state.sessionReady &&
      isRealtimeSocketOpen() &&
      !state.serviceBusy &&
      hasActiveTurn()
    ) {
      schedulePendingTextFlush(reason, 160);
    }
  }, delayMs);
  updateTextComposerState();
}

function retryPendingTextAfterBusyError(message) {
  const pending = state.pendingTextRequest;
  const detail = String(message?.message || "");
  if (!pending || !pending.dispatched || !/assistant request is still running/i.test(detail)) {
    return false;
  }
  clearRealtimeResponseTimer();
  pending.dispatched = false;
  setOrbMode("live", "当前回合即将结束，排队的文字会接着发送。");
  schedulePendingTextFlush("backend.busy", 180);
  return true;
}

function shouldSuppressBusyBackendError(message) {
  const detail = String(message?.message || "");
  if (!/assistant request is still running/i.test(detail)) {
    return false;
  }
  return state.speechActive || state.phase === "speech-ended" || state.phase === "asr";
}

function handleTextComposerSubmit(event) {
  event.preventDefault();
  if (!state.textInputEnabled) {
    return;
  }
  if (state.textInputComposing) {
    return;
  }
  const text = String(els.textPromptInput.value || "").trim();
  if (!text) {
    els.textPromptInput.focus();
    return;
  }
  queueTextRequest(text);
  els.textPromptInput.value = "";
  updateTextComposerState();

  if (!state.ws) {
    void connectRealtime({ withMicrophone: false });
    return;
  }

  if (hasActiveTurn()) {
    state.textInterruptPending = true;
    updateTextComposerState();
    stopPlaybackQueue();
    if (sendRealtimeJson({ type: "interrupt", request_id: `interrupt-${Date.now()}` })) {
      setOrbMode("live", "正在打断当前回合，然后发送排队的文字。");
      appendLog("text.input.interrupt_requested", {
        length: text.length
      });
    } else {
      state.textInterruptPending = false;
      schedulePendingTextFlush("interrupt.send_failed", 0);
    }
    return;
  }

  schedulePendingTextFlush("submit", 0);
}

function getConversationMessage(messageId) {
  return state.conversationMessages.find((message) => message.id === messageId) || null;
}

function removeConversationMessage(messageId) {
  const index = state.conversationMessages.findIndex((message) => message.id === messageId);
  if (index < 0) {
    return false;
  }
  state.conversationMessages.splice(index, 1);
  if (state.currentUserMessageId === messageId) {
    state.currentUserMessageId = null;
  }
  if (state.currentAssistantMessageId === messageId) {
    state.currentAssistantMessageId = null;
  }
  renderConversation();
  return true;
}

function trimConversationMessages() {
  while (state.conversationMessages.length > MAX_VISIBLE_CONVERSATION_MESSAGES) {
    const removed = state.conversationMessages.shift();
    if (removed.id === state.currentUserMessageId) {
      state.currentUserMessageId = null;
    }
    if (removed.id === state.currentAssistantMessageId) {
      state.currentAssistantMessageId = null;
    }
  }
}

function renderConversation() {
  els.conversationScroll.replaceChildren();

  for (const message of state.conversationMessages) {
    const article = document.createElement("article");
    article.className = `message message--${message.role}`;

    const bubble = document.createElement("div");
    bubble.className = `message__bubble transcript transcript--${message.role}`;
    const stagePlaceholder = {
      ASR: "正在识别…",
      LLM: "正在生成回应…",
      Streaming: "正在输出…",
      Speaking: "正在播报…",
      Queued: "已排队，等待当前回合结束…"
    }[message.stageText] || "";
    bubble.textContent = message.text || stagePlaceholder;

    article.appendChild(bubble);
    els.conversationScroll.appendChild(article);
  }

  els.conversationScroll.scrollTop = els.conversationScroll.scrollHeight;
}

function clearConversation() {
  clearRealtimeResponseTimer();
  clearPendingTextRequest();
  state.conversationMessages = [];
  state.currentUserMessageId = null;
  state.currentAssistantMessageId = null;
  state.nextMessageId = 1;
  renderConversation();
}

function clearContext() {
  if (state.serviceBusy) {
    return;
  }

  // If a turn is mid-flight (TTS playback or LLM reply), stop local playback
  // and interrupt the backend before wiping the context.
  if (hasActiveTurn()) {
    const requestId = state.realtimeResponseRequestId;
    rememberRealtimeRequestId(requestId);
    stopPlaybackQueue();
    sendRealtimeJson({ type: "interrupt", request_id: requestId || makeRealtimeRequestId("interrupt") });
  }

  // Tell the backend to drop the short-term conversation context. Long-term
  // memory is intentionally left untouched.
  const contextCleared = sendRealtimeJson({
    type: "context.clear",
    request_id: `clear-${Date.now()}`
  });

  clearConversation();

  if (isVoiceSessionActive()) {
    setTurnPhase("listening");
    setOrbMode("listening", "对话已清空，可以开始新的回合。");
  } else {
    setTurnPhase("idle");
    setOrbMode(getReadyOrbMode(), "对话已清空，可以开始新的回合。");
  }

  appendLog("context.clear_requested", { sent_to_backend: contextCleared });
}

function beginConversationMessage(role, text = "", stageText = "Idle", stageTone = null) {
  const message = {
    id: state.nextMessageId,
    role,
    text,
    stageText,
    stageTone
  };
  state.nextMessageId += 1;
  state.conversationMessages.push(message);
  if (role === "user") {
    state.currentUserMessageId = message.id;
  } else {
    state.currentAssistantMessageId = message.id;
  }
  trimConversationMessages();
  renderConversation();
  return message;
}

function updateConversationMessage(messageId, updates) {
  const message = getConversationMessage(messageId);
  if (!message) {
    return null;
  }
  Object.assign(message, updates);
  renderConversation();
  return message;
}

function getCurrentConversationMessage(role) {
  const messageId = role === "user" ? state.currentUserMessageId : state.currentAssistantMessageId;
  return getConversationMessage(messageId);
}

function setConversationStage(role, text, tone) {
  const stageEl = role === "user" ? els.userStage : els.assistantStage;
  const label = role === "user" ? "聆听" : "回应";
  const stageLabels = {
    Idle: "空闲",
    Waiting: "等待",
    Done: "完成",
    Listening: "聆听中",
    ASR: "识别中",
    LLM: "生成中",
    Speaking: "播报中",
    Interrupted: "已打断",
    Queued: "排队中",
    "Audio Error": "播报错误",
    Error: "错误",
    "Speech End": "语音结束",
    Streaming: "流式中"
  };
  stageEl.textContent = `${label} ${stageLabels[text] || text}`;
  stageEl.className = "stage-pill header-stage";
  if (tone) {
    stageEl.classList.add(`stage-pill--${tone}`);
  }
}

function setConversationText(role, text, stageText, stageTone) {
  const message = getCurrentConversationMessage(role);
  if (!message) {
    beginConversationMessage(role, text || "", stageText, stageTone);
    if (stageText) {
      setConversationStage(role, stageText, stageTone);
    }
    return;
  }
  updateConversationMessage(message.id, {
    text: text || ""
  });
  if (stageText) {
    setConversationStage(role, stageText, stageTone);
  }
}

function appendConversationText(role, text) {
  const value = text || "";
  if (!value) {
    return;
  }
  const message = getCurrentConversationMessage(role) || beginConversationMessage(role, "", "Streaming", "active");
  updateConversationMessage(message.id, {
    text: `${message.text || ""}${value}`
  });
}

function updateLlmModelDisplay() {
  const { modelPath, modelName, modelSize } = state.llm;
  els.llmModelPath.value = modelPath || "";

  if (modelName) {
    els.llmModelName.textContent = modelName;
    els.llmModelSize.textContent = modelSize || "";
    els.llmModelInfo.classList.add("llm-model-info--loaded");
  } else {
    els.llmModelName.textContent = "未选择模型";
    els.llmModelSize.textContent = "";
    els.llmModelInfo.classList.remove("llm-model-info--loaded");
  }

  if (state.llm.mode !== "api") {
    els.llmStatus.textContent = modelName
      ? `已选择: ${modelName}${modelSize ? ` (${modelSize})` : ""}`
      : "请选择一个 GGUF 格式的大语言模型文件。";
  }
}

function updateLlmApiDisplay() {
  els.llmApiBaseUrl.value = state.llm.api.baseUrl || "";
  els.llmApiKey.value = state.llm.api.apiKey || "";
  els.llmApiModel.value = state.llm.api.model || "";
  const bridgeManaged = Boolean(state.backend.bridgeManaged || state.backend.bridgeUrl);
  for (const input of [els.llmApiBaseUrl, els.llmApiKey, els.llmApiModel]) {
    input.readOnly = bridgeManaged;
    input.title = bridgeManaged ? "当前由 Agent bridge 管理" : "";
  }
  if (els.llmRuntimeHint) {
    els.llmRuntimeHint.textContent = bridgeManaged
      ? `当前由 Agent bridge 固定使用 ${state.backend.llmModel || "MiMo"}；下方值仅作本机备用配置。`
      : "实时对话默认走云端 API；配置保存在本机。";
  }
}

function setLlmMode(mode, { persist = false } = {}) {
  const nextMode = mode === "api" ? "api" : "local";
  state.llm.mode = nextMode;
  const isApi = nextMode === "api";

  els.llmModeLocalBtn.classList.toggle("is-active", !isApi);
  els.llmModeApiBtn.classList.toggle("is-active", isApi);
  els.llmModeLocalBtn.setAttribute("aria-selected", String(!isApi));
  els.llmModeApiBtn.setAttribute("aria-selected", String(isApi));
  els.llmLocalPanel.hidden = isApi;
  els.llmApiPanel.hidden = !isApi;
  const bridgeManaged = Boolean(state.backend.bridgeManaged || state.backend.bridgeUrl);
  els.llmModeApiBtn.disabled = false;
  els.llmModeLocalBtn.disabled = bridgeManaged;
  els.applyLlmBtn.disabled = bridgeManaged;

  if (isApi) {
    const { model } = state.llm.api;
    els.llmStatus.textContent = bridgeManaged
      ? `桥接模式：${state.backend.llmModel || model || "MiMo"}（当前会话固定）`
      : model ? `API 模式：${model}` : "请填写请求地址、API Key 和模型名。";
  } else {
    updateLlmModelDisplay();
  }

  if (persist) {
    void window.desktopApp.setLlmConfig({ mode: nextMode }).then(() => {
      renderResourceStatus();
    });
  } else {
    renderResourceStatus();
  }
}

function setResourceBadge(el, mode, text) {
  el.textContent = text;
  el.className = "resource-badge";
  if (mode) {
    el.classList.add(`resource-badge--${mode}`);
  }
}

function renderResourceStatus() {
  const status = state.resourceStatus;
  if (!status) {
    setResourceBadge(els.resourceLlamaState, "", "检测中");
    setResourceBadge(els.resourceGgufState, "", "检测中");
    setResourceBadge(els.resourceAsrState, "", "检测中");
    setResourceBadge(els.resourceTtsState, "", "检测中");
    els.resourceHint.textContent = "正在检查本地资源…";
    return;
  }

  const llmApiReady = state.llm.mode === "api"
    && Boolean(String(state.llm.api.baseUrl || "").trim() && String(state.llm.api.model || "").trim());
  const asrCloud = String(state.backend.asrMode || "cloud").toLowerCase() === "cloud";
  const ttsCloud = String(state.backend.ttsMode || "cloud").toLowerCase() === "cloud";

  setResourceBadge(
    els.resourceLlamaState,
    state.llm.mode === "api" && llmApiReady || status.llama.exists ? "ok" : "warn",
    state.llm.mode === "api" ? (llmApiReady ? "云端 API" : "待配置") : status.llama.exists ? "已安装" : "未找到"
  );
  setResourceBadge(
    els.resourceAsrState,
    asrCloud || status.asr.exists ? "ok" : "warn",
    asrCloud ? "云端 API" : status.asr.exists ? "本地已安装" : "未找到"
  );
  setResourceBadge(
    els.resourceTtsState,
    ttsCloud || status.tts.exists ? "ok" : "warn",
    ttsCloud ? "云端 API" : status.tts.exists ? "本地已安装" : "未找到"
  );

  if (state.llm.mode === "api") {
    setResourceBadge(els.resourceGgufState, llmApiReady ? "ok" : "warn", llmApiReady ? "无需本地 GGUF" : "待配置 API");
  } else if (status.llm.exists) {
    setResourceBadge(els.resourceGgufState, "ok", "已就绪");
  } else if (status.llm.source === "assets.multiple") {
    setResourceBadge(els.resourceGgufState, "warn", "请选择模型");
  } else {
    setResourceBadge(els.resourceGgufState, "warn", "未找到");
  }

  const missing = [];
  if (state.llm.mode === "api") {
    if (!String(state.llm.api.baseUrl || "").trim()) missing.push("API 地址");
    if (!String(state.llm.api.model || "").trim()) missing.push("模型 ID");
  } else {
    if (!status.llama.exists) missing.push("本地运行时");
    if (!status.llm.exists) missing.push(status.llm.source === "assets.multiple" ? "GGUF 模型选择" : "GGUF");
  }
  if (!asrCloud && !status.asr.exists) missing.push("本地 ASR");
  if (!ttsCloud && !status.tts.exists) missing.push("本地 TTS");

  if (!missing.length) {
    if (state.llm.mode === "api") {
      const audio = [asrCloud ? "ASR 云端" : "ASR 本地", ttsCloud ? "TTS 云端" : "TTS 本地"].join("、");
      els.resourceHint.textContent = `当前使用 MiMo 云端 Agent；${audio}，本地模型无需安装。`;
    } else {
      const ggufSource = status.llm.source === "assets.auto" ? "自动选择的 GGUF" : "已配置的 GGUF";
      els.resourceHint.textContent = `本地 Agent 已就绪，使用 ${ggufSource}。`;
    }
    return;
  }

  els.resourceHint.textContent = `还需要配置：${missing.join("、")}。资源目录：${status.assetsRoot || "默认目录"}`;
}

async function detectResources() {
  if (!window.desktopApp.getResourceStatus) {
    return;
  }

  els.detectResourcesBtn.disabled = true;
  els.resourceHint.textContent = "正在检查本地资源…";

  try {
    const status = await window.desktopApp.getResourceStatus();
    state.resourceStatus = status;
    renderResourceStatus();
    appendLog("assets.status", status);
  } catch (error) {
    appendLog("assets.status_error", String(error));
    els.resourceHint.textContent = "资源检测失败，请查看日志。";
  } finally {
    els.detectResourcesBtn.disabled = false;
  }
}

async function loadLlmConfig() {
  try {
    const config = await window.desktopApp.getLlmConfig();
    const bridgeManaged = Boolean(state.backend.bridgeManaged || state.backend.bridgeUrl);
    state.llm.mode = bridgeManaged ? "api" : (config.mode === "api" ? "api" : "local");
    state.llm.api.baseUrl = bridgeManaged ? state.backend.bridgeUrl : (config.api?.baseUrl || "");
    state.llm.api.apiKey = bridgeManaged ? "" : (config.api?.apiKey || "");
    state.llm.api.model = bridgeManaged ? (state.backend.llmModel || "mimo-v2.6-flash") : (config.api?.model || "");

    const modelPath = config.modelPath || null;
    if (modelPath) {
      const info = await window.desktopApp.getLlmModelInfo(modelPath);
      state.llm.modelPath = modelPath;
      state.llm.modelName = info.name || null;
      state.llm.modelSize = info.size || null;
    } else {
      state.llm.modelPath = null;
      state.llm.modelName = null;
      state.llm.modelSize = null;
    }

    updateLlmModelDisplay();
    updateLlmApiDisplay();
    setLlmMode(state.llm.mode);
    updateLlmApiDisplay();
  } catch (error) {
    appendLog("llm.config.load_error", String(error));
  }
}

async function browseForModel() {
  try {
    projectVisualState({ state: "uploading", source: "local_model", phase: "selecting", duration_ms: 1200, priority: 30 });
    const result = await window.desktopApp.showModelFileDialog();
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return;
    }
    const filePath = result.filePaths[0];
    const info = await window.desktopApp.getLlmModelInfo(filePath);
    if (!info.exists) {
      appendLog("llm.model.not_found", { path: filePath });
      return;
    }
    state.llm.modelPath = filePath;
    state.llm.modelName = info.name;
    state.llm.modelSize = info.size;
    updateLlmModelDisplay();
    appendLog("llm.model.selected", { path: filePath, name: info.name, size: info.size });
  } catch (error) {
    appendLog("llm.browse.error", String(error));
  }
}

async function applyLlmConfig() {
  if (state.llm.mode === "api") {
    return applyLlmApiConfig();
  }
  const { modelPath } = state.llm;
  if (!modelPath) {
    appendLog("llm.config.no_model", "请先选择模型文件。");
    els.llmStatus.textContent = "请先选择一个 GGUF 模型文件。";
    return;
  }
  try {
    const saved = await window.desktopApp.setLlmConfig({ mode: "local", modelPath });
    if (saved) {
      appendLog("llm.config.saved", { mode: "local", modelPath });
      void detectResources();
      els.llmStatus.textContent = `配置已保存: ${state.llm.modelName}${state.llm.modelSize ? ` (${state.llm.modelSize})` : ""}。重新启动会话后生效。`;
    } else {
      appendLog("llm.config.save_failed", "模型配置保存失败。");
    }
  } catch (error) {
    appendLog("llm.config.error", String(error));
  }
}

async function applyLlmApiConfig() {
  if (state.backend.bridgeManaged || state.backend.bridgeUrl) {
    els.llmStatus.textContent = `当前由 Agent bridge 固定使用 ${state.backend.llmModel || "MiMo"}，本机表单不会覆盖正在运行的会话。`;
    return;
  }
  const baseUrl = els.llmApiBaseUrl.value.trim();
  const apiKey = els.llmApiKey.value.trim();
  const model = els.llmApiModel.value.trim();

  if (!baseUrl) {
    appendLog("llm.config.no_base_url", "请填写 API 请求地址。");
    els.llmStatus.textContent = "请填写请求地址。";
    return;
  }
  if (!model) {
    appendLog("llm.config.no_api_model", "请填写模型 ID。");
    els.llmStatus.textContent = "请填写模型名。";
    return;
  }

  state.llm.api.baseUrl = baseUrl;
  state.llm.api.apiKey = apiKey;
  state.llm.api.model = model;

  try {
    const saved = await window.desktopApp.setLlmConfig({
      mode: "api",
      api: { baseUrl, apiKey, model }
    });
    if (saved) {
      // Do not log the api key.
      appendLog("llm.config.saved", { mode: "api", baseUrl, model, apiKey: apiKey ? "***" : "" });
      renderResourceStatus();
      els.llmStatus.textContent = `API 配置已保存: ${model} @ ${baseUrl}。重新启动会话后生效。`;
    } else {
      appendLog("llm.config.save_failed", "模型配置保存失败。");
    }
  } catch (error) {
    appendLog("llm.config.error", String(error));
  }
}

async function browseForAudio() {
  try {
    projectVisualState({ state: "uploading", source: "reference_audio", phase: "selecting", duration_ms: 1200, priority: 30 });
    const result = await window.desktopApp.showAudioFileDialog();
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return;
    }
    const filePath = result.filePaths[0];
    els.promptAudioPath.value = filePath;

    // Extract filename without extension and fill Reference Text
    const fileNameWithExt = filePath.split(/[\\\/]/).pop();
    const lastDotIndex = fileNameWithExt.lastIndexOf(".");
    const fileName = lastDotIndex !== -1 ? fileNameWithExt.substring(0, lastDotIndex) : fileNameWithExt;
    els.promptText.value = fileName;

    applyTtsOptions(false);
    appendLog("tts.audio.selected", { path: filePath });
  } catch (error) {
    appendLog("tts.audio.browse_error", String(error));
  }
}

function describeAssetsRootSource(source) {
  switch (source) {
    case "env":
      return "环境变量 MINIMIND_ASSETS_ROOT";
    case "config":
      return "已选目录";
    case "default":
      return "默认目录";
    default:
      return source || "未知来源";
  }
}

async function refreshAssetsRoot() {
  if (!window.desktopApp.getAssetsRoot) {
    return;
  }
  try {
    const info = await window.desktopApp.getAssetsRoot();
    els.assetsRootPath.value = info.resolvedPath || "";
    const sourceLabel = describeAssetsRootSource(info.source);
    if (!info.exists) {
      els.assetsRootStatus.textContent = `目录不存在：${info.resolvedPath || "(空)"}。请重新选择 assets 文件夹。`;
    } else if (info.source === "env") {
      els.assetsRootStatus.textContent = `当前使用${sourceLabel}，界面选择被忽略。`;
    } else {
      els.assetsRootStatus.textContent = `当前使用${sourceLabel}：${info.resolvedPath}`;
    }
    // Disable manual controls when an env override is in effect.
    const envLocked = info.source === "env";
    els.browseAssetsRootBtn.disabled = envLocked;
    els.resetAssetsRootBtn.disabled = envLocked;
  } catch (error) {
    els.assetsRootStatus.textContent = "读取资源目录失败。";
    appendLog("assets.root.read_error", String(error));
  }
}

async function browseForAssetsRoot() {
  if (!window.desktopApp.chooseAssetsRoot) {
    return;
  }
  try {
    projectVisualState({ state: "uploading", source: "assets", phase: "selecting", duration_ms: 1200, priority: 30 });
    const result = await window.desktopApp.chooseAssetsRoot();
    if (result.canceled) {
      return;
    }
    appendLog("assets.root.selected", { path: result.path });
    await refreshAssetsRoot();
    await detectResources();
    els.assetsRootStatus.textContent = `已选择：${result.path}。如服务正在运行，请重启服务后生效。`;
  } catch (error) {
    appendLog("assets.root.select_error", String(error));
  }
}

async function resetAssetsRoot() {
  if (!window.desktopApp.clearAssetsRoot) {
    return;
  }
  try {
    await window.desktopApp.clearAssetsRoot();
    appendLog("assets.root.reset", {});
    await refreshAssetsRoot();
    await detectResources();
    els.assetsRootStatus.textContent = "已恢复默认目录。如服务正在运行，请重启服务后生效。";
  } catch (error) {
    appendLog("assets.root.reset_error", String(error));
  }
}

function readNumberInput(el, fallback, min, max) {
  const value = Number(el.value);
  const safe = Number.isFinite(value) ? value : fallback;
  return Math.max(min ?? safe, Math.min(max ?? safe, safe));
}

function readTtsOptions() {
  const promptAudioPath = String(els.promptAudioPath.value || "").trim();
  const promptText = String(els.promptText.value || "").trim();
  const hasCompleteReference = Boolean(promptAudioPath && promptText);
  return {
    model_version: String(els.ttsModelVersion.value || "").trim() || "1.5",
    lora_selection: String(els.ttsLoraSelect.value || "").trim() || null,
    prompt_audio_path: hasCompleteReference ? promptAudioPath : null,
    prompt_text: hasCompleteReference ? promptText : null,
    cfg_value: readNumberInput(els.ttsCfgValue, 2.0, 0.1, 10),
    inference_timesteps: Math.round(readNumberInput(els.ttsInferenceTimesteps, 10, 1, 100)),
    seed: Math.round(readNumberInput(els.ttsSeed, -1))
  };
}

function applyTtsConfigToUi(config) {
  els.promptAudioPath.value = config.prompt_audio_path || "";
  els.promptText.value = config.prompt_text || "";

  if (config.model_version) {
    const options = [...els.ttsModelVersion.options];
    if (options.some(opt => opt.value === config.model_version)) {
      els.ttsModelVersion.value = config.model_version;
    }
  }

  if (config.lora_selection) {
    const options = [...els.ttsLoraSelect.options];
    if (options.some(opt => opt.value === config.lora_selection)) {
      els.ttsLoraSelect.value = config.lora_selection;
    }
  } else {
    els.ttsLoraSelect.value = "";
  }
  if (config.cfg_value !== undefined && config.cfg_value !== null) {
    els.ttsCfgValue.value = config.cfg_value;
  }
  if (config.inference_timesteps !== undefined && config.inference_timesteps !== null) {
    els.ttsInferenceTimesteps.value = config.inference_timesteps;
  }
  if (config.seed !== undefined && config.seed !== null) {
    els.ttsSeed.value = config.seed;
  }
  state.ttsOptions = readTtsOptions();
  updateTtsStatus();
}

async function loadTtsConfigFromStorage() {
  try {
    const config = await window.desktopApp.getTtsConfig();
    if (config) {
      applyTtsConfigToUi(config);
      await normalizeTtsReferencePath();
      appendLog("tts.config.loaded", config);
    }
  } catch (error) {
    appendLog("tts.config.load_error", String(error));
  }
}

async function saveTtsConfigToStorage() {
  try {
    const config = state.ttsOptions;
    const saved = await window.desktopApp.saveTtsConfig(config);
    if (saved) {
      appendLog("tts.config.saved", config);
    }
  } catch (error) {
    appendLog("tts.config.save_error", String(error));
  }
}

function updateTtsStatus() {
  const options = state.ttsOptions;
  const voice = options.lora_selection || "茉莉（默认）";
  const seed = Number(options.seed) >= 0 ? options.seed : "随机";
  const typedReferencePath = String(els.promptAudioPath.value || "").trim();
  const typedReferenceText = String(els.promptText.value || "").trim();
  const referenceStatus = options.prompt_audio_path
    ? "参考音频已启用"
    : typedReferencePath && !typedReferenceText
      ? "参考音频未启用：还需要文本"
      : "默认音色";
  els.ttsStatus.textContent = `音色：${voice} · ${referenceStatus} · CFG ${options.cfg_value} · ${options.inference_timesteps} 步 · 随机种子 ${seed}`;
  if (els.ttsRuntimeTitle) {
    const cloud = String(state.backend.ttsMode || "cloud").toLowerCase() === "cloud";
    els.ttsRuntimeTitle.textContent = cloud ? "云端 TTS · 当前使用" : "本地 TTS · 当前使用";
    els.ttsRuntimeHint.textContent = cloud
      ? "当前回合由 MiMo 云端语音流式合成；下方本地配置不会抢占语音链路。"
      : "当前回合使用本地语音模型；下方参数会在下一次回合生效。";
  }
}

async function normalizeTtsReferencePath() {
  const promptAudioPath = String(els.promptAudioPath.value || "").trim();
  if (!promptAudioPath || !window.desktopApp.getPathInfo) {
    return false;
  }

  try {
    const pathInfo = await window.desktopApp.getPathInfo(promptAudioPath);
    if (pathInfo.exists && pathInfo.type === "file") {
      return false;
    }
  } catch (error) {
    appendLog("tts.reference.check_error", String(error));
    return false;
  }

  els.promptAudioPath.value = "";
  state.ttsOptions = readTtsOptions();
  updateTtsStatus();
  await saveTtsConfigToStorage();
  appendLog("tts.reference.cleared_missing", { path: promptAudioPath });
  els.ttsStatus.textContent = "参考音频文件已不存在，已清除该配置。";
  return true;
}

function applyTtsOptions(sendToBackend = true) {
  state.ttsOptions = readTtsOptions();
  updateTtsStatus();
  saveTtsConfigToStorage();
  if (sendToBackend && state.ws && state.ws.readyState === WebSocket.OPEN) {
    state.ws.send(JSON.stringify({ type: "tts.configure", tts_options: state.ttsOptions }));
  }
  appendLog("tts.config.local", state.ttsOptions);
}

async function refreshLoraCatalog() {
  const current = els.ttsLoraSelect.value;
  let models = [];
  let source = "local";

  try {
    const localResult = await window.desktopApp.scanLoraLocal();
    models = localResult.models || [];
    appendLog("tts.lora.local_scan", { count: models.length });
  } catch (error) {
    appendLog("tts.lora.local_scan_error", String(error));
  }

  if (models.length === 0 && state.backend.httpBase) {
    try {
      const response = await fetch(`${state.backend.httpBase}/tts/lora/catalog`);
      if (response.ok) {
        const payload = await response.json();
        models = payload.models || [];
        source = "backend";
        appendLog("tts.lora.backend_scan", { count: models.length });
      }
    } catch (error) {
      appendLog("tts.lora.backend_scan_error", String(error));
    }
  }

  els.ttsLoraSelect.innerHTML = '<option value="">默认音色</option>';
  for (const model of models) {
    const option = document.createElement("option");
    option.value = model.path;
    option.textContent = model.base_model ? `${model.label} [${model.base_model}]` : model.label;
    els.ttsLoraSelect.appendChild(option);
  }
  const preferred = current || models.find((model) => model.default)?.path || "";
  if ([...els.ttsLoraSelect.options].some((option) => option.value === preferred)) {
    els.ttsLoraSelect.value = preferred;
  }
  state.ttsOptions = readTtsOptions();
  updateTtsStatus();
  appendLog("tts.lora.catalog", { count: models.length, source });
}

function enhanceNativeSelect(select) {
  if (!select || select.dataset.customized === "true") return;
  select.dataset.customized = "true";
  const wrapper = document.createElement("div");
  wrapper.className = "custom-select";
  select.parentNode.insertBefore(wrapper, select);
  wrapper.appendChild(select);
  select.classList.add("custom-select__native");
  select.tabIndex = -1;

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "custom-select__trigger";
  trigger.setAttribute("aria-haspopup", "listbox");
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-label", select.getAttribute("aria-label") || "选择项");
  trigger.innerHTML = '<span class="custom-select__label"></span><span class="material-symbols-rounded" aria-hidden="true">expand_more</span>';

  const menu = document.createElement("div");
  menu.className = "custom-select__menu";
  menu.setAttribute("role", "listbox");
  menu.hidden = true;
  wrapper.append(trigger, menu);

  const label = trigger.querySelector(".custom-select__label");
  const positionMenu = () => {
    const rect = trigger.getBoundingClientRect();
    const maxHeight = Math.max(140, Math.min(260, window.innerHeight - 24));
    menu.style.left = `${Math.round(rect.left)}px`;
    menu.style.width = `${Math.round(rect.width)}px`;
    menu.style.maxHeight = `${maxHeight}px`;
    const menuHeight = Math.min(menu.scrollHeight || maxHeight, maxHeight);
    const below = window.innerHeight - rect.bottom - 8;
    const top = below >= menuHeight + 6
      ? rect.bottom + 6
      : Math.max(8, rect.top - menuHeight - 6);
    menu.style.top = `${Math.round(top)}px`;
  };
  const close = () => {
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    wrapper.classList.remove("is-open");
    menu.style.left = "";
    menu.style.top = "";
    menu.style.width = "";
  };
  const open = () => {
    if (select.disabled || !select.options.length) return;
    menu.hidden = false;
    positionMenu();
    trigger.setAttribute("aria-expanded", "true");
    wrapper.classList.add("is-open");
  };
  const sync = () => {
    const selected = select.options[select.selectedIndex];
    label.textContent = selected?.textContent || "请选择";
    trigger.disabled = Boolean(select.disabled);
    trigger.setAttribute("aria-disabled", String(select.disabled));
    menu.replaceChildren();
    for (const option of select.options) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "custom-select__option";
      item.dataset.value = option.value;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(option.value === select.value));
      item.innerHTML = `<span>${escapeHtml(option.textContent || option.value)}</span><span class="material-symbols-rounded" aria-hidden="true">check</span>`;
      item.disabled = option.disabled;
      item.addEventListener("click", () => {
        if (option.disabled) return;
        select.value = option.value;
        select.dispatchEvent(new Event("change", { bubbles: true }));
        close();
        sync();
        trigger.focus();
      });
      menu.appendChild(item);
    }
  };
  trigger.addEventListener("click", () => (menu.hidden ? open() : close()));
  trigger.addEventListener("keydown", (event) => {
    if (["ArrowDown", "Enter", " "].includes(event.key)) {
      event.preventDefault();
      open();
      menu.querySelector(".custom-select__option[aria-selected='true']")?.focus();
    }
  });
  document.addEventListener("pointerdown", (event) => {
    if (!wrapper.contains(event.target)) close();
  });
  window.addEventListener("resize", () => {
    if (!menu.hidden) positionMenu();
  });
  els.toolPanel?.addEventListener("scroll", () => {
    if (!menu.hidden) positionMenu();
  });
  new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true });
  select.addEventListener("change", sync);
  sync();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function extensionFetch(path, options = {}) {
  if (!state.backend.bridgeUrl) throw new Error("Agent bridge 未连接");
  return fetch(`${state.backend.bridgeUrl}${path}`, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) }
  });
}

const TASK_STATUS_LABELS = {
  queued: "排队中",
  running: "执行中",
  completed: "已完成",
  failed: "失败",
  cancelled: "已取消",
  interrupted: "已中断"
};
const TASK_CANCELABLE_STATUSES = new Set(["queued", "running"]);
const MAX_RENDERED_TASKS = 24;

function sortBackgroundTasks(tasks) {
  return [...tasks].sort((left, right) => {
    const leftTime = Date.parse(taskField(left, "updatedAt", "updated_at", "createdAt", "created_at")) || 0;
    const rightTime = Date.parse(taskField(right, "updatedAt", "updated_at", "createdAt", "created_at")) || 0;
    return rightTime - leftTime;
  });
}

function formatTaskTime(value) {
  const timestamp = Date.parse(value || "");
  if (!Number.isFinite(timestamp)) return "刚刚";
  return new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" }).format(timestamp);
}

function setTaskConnectionState(tone, label) {
  if (!els.taskConnectionState) return;
  els.taskConnectionState.className = `task-connection-badge task-connection-badge--${tone}`;
  els.taskConnectionState.textContent = label;
}

function normalizeTaskRecord(raw) {
  const task = raw && typeof raw === "object" && raw.task && typeof raw.task === "object"
    ? raw.task
    : raw;
  if (!task || typeof task !== "object") return null;
  const id = String(task.id || task.taskId || task.task_id || "").trim();
  if (!id) return null;
  return { ...task, id };
}

function taskField(task, ...names) {
  for (const name of names) {
    const value = task?.[name];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return "";
}

function taskProgressDetails(task) {
  const progress = task?.progress && typeof task.progress === "object" ? task.progress : {};
  const toolName = taskField(progress, "toolName", "tool_name") || taskField(task, "progressToolName", "progress_tool_name");
  const message = taskField(progress, "message", "text", "summary") || taskField(task, "progressMessage", "progress_message");
  const rawPercent = progress.percent ?? progress.progress ?? task.percent;
  const percent = Number(rawPercent);
  return {
    toolName,
    message,
    percent: Number.isFinite(percent) && percent >= 0 && percent <= 100 ? Math.round(percent) : null
  };
}

function renderBackgroundTasks() {
  if (!els.backgroundTaskList) return;
  const tasks = state.tasks.slice(0, MAX_RENDERED_TASKS);
  els.backgroundTaskList.replaceChildren();
  if (!tasks.length) {
    els.backgroundTaskList.innerHTML = '<div class="task-empty-state"><span class="material-symbols-rounded" aria-hidden="true">hourglass_empty</span><span>暂无后台任务</span></div>';
    return;
  }
  for (const task of tasks) {
    const statusValue = taskField(task, "status", "state").toLowerCase();
    const status = TASK_STATUS_LABELS[statusValue] ? statusValue : "queued";
    const progress = taskProgressDetails(task);
    const agent = taskField(task, "agent", "agentName", "agent_name") || "Pi Agent";
    const summary = taskField(task, "summary", "title", "task", "prompt") || "后台任务";
    const updatedAt = taskField(task, "updatedAt", "updated_at", "createdAt", "created_at");
    const card = document.createElement("article");
    card.className = `background-task background-task--${escapeHtml(status)}`;
    card.innerHTML = `
      <div class="background-task__topline">
        <span class="background-task__agent">${escapeHtml(agent)}</span>
        <span class="background-task__status">${escapeHtml(TASK_STATUS_LABELS[status] || status)}</span>
      </div>
      <p class="background-task__summary">${escapeHtml(summary)}</p>
      <div class="background-task__progress">
        ${progress.toolName ? `<span class="background-task__tool">${escapeHtml(progress.toolName)}</span>` : ""}
        <span class="background-task__message">${escapeHtml(progress.message || ({ completed: "任务已完成", failed: taskField(task, "error") || "任务失败", cancelled: "任务已取消", interrupted: "任务已中断" }[status] || "等待进度更新"))}</span>
        ${progress.percent !== null ? `<span class="background-task__percent">${progress.percent}%</span>` : ""}
      </div>
      <div class="background-task__footer">
        <time datetime="${escapeHtml(updatedAt)}">${escapeHtml(formatTaskTime(updatedAt))}</time>
        ${TASK_CANCELABLE_STATUSES.has(status) ? `<button type="button" class="text-btn background-task__cancel" data-task-cancel="${escapeHtml(task.id)}" aria-label="取消后台任务">取消</button>` : ""}
      </div>`;
    els.backgroundTaskList.appendChild(card);
  }
}

function upsertBackgroundTask(rawTask) {
  const task = normalizeTaskRecord(rawTask);
  if (!task) return;
  const existingIndex = state.tasks.findIndex((item) => item.id === task.id);
  if (existingIndex >= 0) {
    state.tasks[existingIndex] = { ...state.tasks[existingIndex], ...task };
  } else {
    state.tasks.unshift(task);
  }
  state.tasks = sortBackgroundTasks(state.tasks).slice(0, MAX_RENDERED_TASKS);
  renderBackgroundTasks();
}

function handleTaskEvent(event) {
  if (!event || typeof event !== "object") return;
  if (event.type === "task.snapshot") {
    state.tasks = (Array.isArray(event.tasks) ? event.tasks : [])
      .map(normalizeTaskRecord)
      .filter(Boolean)
      .sort((left, right) => (Date.parse(taskField(right, "updatedAt", "createdAt")) || 0) - (Date.parse(taskField(left, "updatedAt", "createdAt")) || 0))
      .slice(0, MAX_RENDERED_TASKS);
    renderBackgroundTasks();
    return;
  }
  if (/^task\.(queued|started|progress|completed|failed|cancelled|interrupted)$/.test(String(event.type || ""))) {
    upsertBackgroundTask(event.task);
  }
}

function parseTaskSseBlock(block) {
  const data = block.split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data || data === "[DONE]") return null;
  try {
    return JSON.parse(data);
  } catch (error) {
    appendLog("tasks.sse_parse_error", String(error));
    return null;
  }
}

async function loadTaskSnapshot() {
  if (!state.backend.bridgeUrl) return;
  const sessionId = encodeURIComponent(getPersistentSessionId());
  try {
    const response = await extensionFetch(`/v1/sessions/${sessionId}/tasks`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    state.tasks = (Array.isArray(payload?.tasks) ? payload.tasks : [])
      .map(normalizeTaskRecord)
      .filter(Boolean)
      .sort((left, right) => (Date.parse(taskField(right, "updatedAt", "createdAt")) || 0) - (Date.parse(taskField(left, "updatedAt", "createdAt")) || 0))
      .slice(0, MAX_RENDERED_TASKS);
    renderBackgroundTasks();
  } catch (error) {
    appendLog("tasks.snapshot_error", String(error));
  }
}

function scheduleTaskReconnect() {
  if (state.taskReconnectTimer || !state.backend.bridgeUrl) return;
  const delay = Math.min(10_000, 1_000 * (2 ** Math.min(state.taskReconnectAttempt, 3)));
  state.taskReconnectAttempt += 1;
  state.taskReconnectTimer = window.setTimeout(() => {
    state.taskReconnectTimer = null;
    void connectTaskEvents();
  }, delay);
}

async function connectTaskEvents() {
  if (!state.backend.bridgeUrl) {
    state.taskEventBridgeUrl = "";
    state.taskEventAbortController?.abort();
    setTaskConnectionState("unknown", "未连接");
    return;
  }
  state.taskEventBridgeUrl = state.backend.bridgeUrl;
  state.taskEventAbortController?.abort();
  const controller = new AbortController();
  state.taskEventAbortController = controller;
  const generation = ++state.taskStreamGeneration;
  setTaskConnectionState("pending", "连接中");
  await loadTaskSnapshot();
  const sessionId = encodeURIComponent(getPersistentSessionId());
  try {
    const response = await fetch(`${state.backend.bridgeUrl}/v1/sessions/${sessionId}/events`, {
      headers: { Accept: "text/event-stream" },
      signal: controller.signal
    });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    setTaskConnectionState("ok", "实时同步");
    state.taskReconnectAttempt = 0;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    while (!controller.signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || "";
      for (const block of blocks) {
        const event = parseTaskSseBlock(block);
        if (event) handleTaskEvent(event);
      }
    }
    if (buffer.trim()) {
      const event = parseTaskSseBlock(buffer);
      if (event) handleTaskEvent(event);
    }
    if (!controller.signal.aborted) throw new Error("task event stream closed");
  } catch (error) {
    if (controller.signal.aborted) return;
    setTaskConnectionState("unknown", "状态未知");
    appendLog("tasks.sse_error", String(error));
    scheduleTaskReconnect();
  } finally {
    if (state.taskStreamGeneration === generation) state.taskEventAbortController = null;
  }
}

async function cancelBackgroundTask(taskId, button) {
  if (!taskId || !state.backend.bridgeUrl) return;
  if (button) button.disabled = true;
  try {
    const sessionId = encodeURIComponent(getPersistentSessionId());
    const encodedTaskId = encodeURIComponent(taskId);
    const response = await extensionFetch(`/v1/sessions/${sessionId}/tasks/${encodedTaskId}/cancel`, { method: "POST" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
    appendLog("tasks.cancel_requested", { task_id: taskId });
    await loadTaskSnapshot();
  } catch (error) {
    appendLog("tasks.cancel_error", String(error));
    if (button) button.disabled = false;
  }
}

function renderExtensionCatalog(payload) {
  if (!els.extensionCatalog) return;
  const extensions = Array.isArray(payload?.extensions) ? payload.extensions : [];
  if (!extensions.length) {
    els.extensionCatalog.innerHTML = '<div class="empty-state"><strong>暂未发现外部扩展</strong><span>Agent bridge 在线后会在这里显示实际加载的扩展。</span></div>';
    return;
  }
  els.extensionCatalog.replaceChildren();
  const toolLabels = {
    set_tts_voice: "切换音色",
    set_assistant_standby: "待机 / 唤醒",
    show_assistant_expression: "角色状态",
    delegate_task: "后台任务",
    cancel_task: "取消任务",
    retry_task: "重试任务",
    cleanup_task_history: "清理任务历史",
    environment_memory: "环境记忆",
    desktop_tools: "桌面工具",
    youtube_media: "YouTube 视频",
    screen_snapshot: "查看屏幕",
    screen_state: "读取界面",
    screen_action: "操作屏幕"
  };
  const musicActionLabels = {
    search: "搜索歌曲",
    recommend: "每日推荐",
    play: "播放",
    pause: "暂停",
    resume: "继续",
    next: "下一首",
    prev: "上一首",
    stop: "停止",
    state: "读取状态",
    volume: "调节音量"
  };
  for (const extension of extensions) {
    const card = document.createElement("article");
    card.className = "extension-card";
    const isMusic = extension.id === "netease_music";
    const auth = extension.auth || {};
    const statusText = isMusic
      ? auth.authenticated ? "已登录" : auth.configured ? "未登录" : "未配置"
      : extension.status || "已加载";
    const statusTone = isMusic
      ? auth.authenticated ? "ok" : "warn"
      : ["已配置", "已加载", "可用"].includes(extension.status) ? "ok" : "warn";
    const actionText = isMusic
      ? (auth.authenticated ? "网易云音乐 CLI 已就绪，可控制本机播放器。" : "在线点歌和搜索需要官方 CLI 登录；本机播放控制仍可用。")
      : (extension.description || "由 Agent bridge 管理的外部能力。");
    const capabilityHtml = (extension.tools || []).length
      ? `<div class="extension-card__capabilities"><span class="capability-label">已注册能力</span><div class="capability-chips">${(extension.tools || []).map((tool) => `<span class="capability-chip">${escapeHtml(toolLabels[tool] || tool)}</span>`).join("")}</div></div>`
      : "";
    card.innerHTML = `
      <div class="extension-card__header">
        <div class="extension-card__identity">
          <span class="extension-card__icon material-symbols-rounded" aria-hidden="true">${isMusic ? "music_note" : "extension"}</span>
          <div><h3>${escapeHtml(extension.label || extension.id)}</h3><p>${isMusic ? "官方 ncm-cli 外部扩展" : "Agent bridge 外部扩展"}</p></div>
        </div>
        <span class="extension-badge extension-badge--${statusTone}">${escapeHtml(statusText)}</span>
      </div>
      <p class="extension-card__description">${escapeHtml(actionText)}</p>
      ${!isMusic ? capabilityHtml : ""}
      ${isMusic ? `
        <div class="music-state" id="musicState">${escapeHtml(extension.player?.summary || "播放器状态未读取")}</div>
        <div class="extension-card__capabilities"><span class="capability-label">已验证能力</span><div class="capability-chips">${(extension.availableActions || []).map((action) => `<span class="capability-chip">${escapeHtml(musicActionLabels[action] || action)}</span>`).join("") || "<span class=\"capability-chip capability-chip--muted\">当前 CLI 未暴露</span>"}</div></div>
        <div class="music-auth-status ${auth.authenticated ? "music-auth-status--ok" : "music-auth-status--warn"}">
          <span class="material-symbols-rounded" aria-hidden="true">${auth.authenticated ? "verified_user" : "login"}</span>
          <span>${escapeHtml(auth.authenticated ? (auth.message || "登录态有效") : `${auth.message || "官方登录态未验证"}；在线点歌未启用，本机控制不受影响`)}</span>
          ${auth.authenticated ? "" : '<button type="button" class="text-btn" data-start-netease-login>打开官方登录终端</button><button type="button" class="text-btn" data-copy-netease-login>复制登录命令</button>'}
        </div>
        <label class="music-volume" for="musicVolume">
          <span class="material-symbols-rounded" aria-hidden="true">volume_up</span>
          <input id="musicVolume" data-music-volume type="range" min="0" max="100" step="1" value="${Number.isFinite(Number(extension.player?.volume)) ? Number(extension.player.volume) : 70}" aria-label="网易云音量">
          <output id="musicVolumeValue">${Number.isFinite(Number(extension.player?.volume)) ? Number(extension.player.volume) : 70}</output>
        </label>
        <div class="extension-card__actions" role="group" aria-label="网易云音乐控制">
          <button type="button" class="icon-action" data-music-action="previous" aria-label="上一首" title="上一首"><span class="material-symbols-rounded" aria-hidden="true">skip_previous</span></button>
          <button type="button" class="icon-action icon-action--primary" data-music-action="pause" aria-label="暂停" title="暂停"><span class="material-symbols-rounded" aria-hidden="true">pause</span></button>
          <button type="button" class="icon-action" data-music-action="resume" aria-label="继续播放" title="继续播放"><span class="material-symbols-rounded" aria-hidden="true">play_arrow</span></button>
          <button type="button" class="icon-action" data-music-action="next" aria-label="下一首" title="下一首"><span class="material-symbols-rounded" aria-hidden="true">skip_next</span></button>
          <button type="button" class="icon-action" data-music-action="stop" aria-label="停止" title="停止"><span class="material-symbols-rounded" aria-hidden="true">stop</span></button>
          <button type="button" class="text-btn" data-music-action="state">刷新播放状态</button>
          <button type="button" class="text-btn" data-extension-refresh="true">刷新登录状态</button>
        </div>` : ""}
    `;
    if (isMusic) {
      const actions = new Set(extension.availableActions || []);
      const authenticated = Boolean(auth.authenticated);
      card.querySelectorAll("[data-music-action]").forEach((button) => {
        const action = button.dataset.musicAction;
        const command = action === "previous" ? "prev" : action;
        button.disabled = !actions.has(command);
        if (!authenticated && !button.disabled) button.title = "本机播放器控制，无需在线登录";
      });
      const volume = card.querySelector("[data-music-volume]");
      if (volume) {
        volume.disabled = !actions.has("volume");
        if (!authenticated && !volume.disabled) volume.title = "本机播放器音量，无需在线登录";
      }
    }
    els.extensionCatalog.appendChild(card);
  }
}

async function copyNeteaseLoginCommand(button) {
  const command = "npx @music163/ncm-cli login";
  try {
    await navigator.clipboard.writeText(command);
    button.textContent = "已复制，登录一次即可";
    appendLog("extensions.netease.login_command_copied", { command });
  } catch (error) {
    appendLog("extensions.netease.login_command_copy_error", String(error));
    button.textContent = command;
  }
}

async function startNeteaseLogin(button) {
  try {
    const response = await extensionFetch("/v1/extensions/netease-music/login", { method: "POST" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
    button.textContent = "登录终端已打开";
    appendLog("extensions.netease.login_started");
    window.setTimeout(() => void loadExtensionCatalog(), 1_000);
  } catch (error) {
    appendLog("extensions.netease.login_start_error", String(error));
    button.textContent = "打开失败，请复制命令";
  }
}

async function loadExtensionCatalog() {
  if (!els.extensionCatalog || !state.backend.bridgeUrl) {
    if (els.extensionCatalog) els.extensionCatalog.innerHTML = '<div class="empty-state"><strong>Agent bridge 未连接</strong><span>扩展面板不会影响语音对话，请先启动 agent bridge。</span></div>';
    return;
  }
  try {
    const response = await extensionFetch("/v1/extensions");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    state.extensionCatalog = await response.json();
    renderExtensionCatalog(state.extensionCatalog);
  } catch (error) {
    appendLog("extensions.status_error", String(error));
    els.extensionCatalog.innerHTML = '<div class="empty-state"><strong>扩展状态暂不可用</strong><span>Agent bridge 未返回扩展状态，语音链路仍可独立运行。</span></div>';
  }
}

async function controlNeteaseMusic(action, details = {}) {
  try {
    const response = await extensionFetch("/v1/extensions/netease-music/control", {
      method: "POST",
      body: JSON.stringify({ action, ...details })
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload?.error?.message || `HTTP ${response.status}`);
    appendLog("extensions.netease.control", { action, state: payload.state || null });
    const musicState = document.getElementById("musicState");
    if (musicState) musicState.textContent = payload.summary || "播放器状态已更新";
    if (action === "volume") {
      const value = Number(details.level);
      const output = document.getElementById("musicVolumeValue");
      if (output && Number.isFinite(value)) output.value = String(value);
    }
  } catch (error) {
    appendLog("extensions.netease.control_error", String(error));
    const musicState = document.getElementById("musicState");
    if (musicState) musicState.textContent = `操作失败：${String(error.message || error)}`;
  }
}

function setBackendState(text, tone) {
  const labels = {
    "Backend Offline": "服务未启动",
    "Backend Error": "服务错误",
    "Backend Reachable": "服务可用",
    "Backend Not Configured": "服务未配置",
    "Checking Backend": "检查服务",
    "WebSocket Live": "实时连接",
    "WebSocket Error": "实时连接错误",
    "Starting Services": "启动服务",
    "Service Start Failed": "服务启动失败",
    "Preparing Audio": "准备音频",
    "Audio Output Error": "音频输出错误",
    "Microphone Error": "麦克风错误",
    "Opening WebSocket": "打开实时连接",
    "Stopping Session": "停止会话",
    "Services Stopped": "服务已停止",
    "Stop Failed": "停止失败",
    "LLM Empty": "模型未返回文本",
    "LLM Error": "模型错误",
    "ASR Error": "识别错误",
    "Models Warmed": "模型已预热",
    "Warmup Failed": "预热失败"
  };
  const serviceStarting = /^(.+) Starting$/.exec(String(text));
  const displayText = labels[text]
    || (serviceStarting ? `${serviceStarting[1] === "realtime" ? "实时服务" : serviceStarting[1]} 启动中` : text);
  els.backendState.textContent = displayText;
  els.backendState.className = "status-pill";
  if (tone) {
    els.backendState.classList.add(`status-pill--${tone}`);
  }
}

function renderOrbMode(mode, caption, effect) {
  const visualState = {
    mode: mode || "idle",
    caption: caption || "",
    effect: effect || null
  };
  window.__whisperaVisualState = visualState;
  window.dispatchEvent(new CustomEvent("whispera:orb-state", {
    detail: visualState
  }));
  if (!els.orb || !els.orbCaption) {
    return;
  }

  els.orb.className = "orb";
  if (mode) {
    els.orb.classList.add(`orb--${mode}`);
  }
  els.orbCaption.textContent = caption;
}

function renderStandbyState(sleeping, phrase = state.backend.wakeWordPhrase || "小爱同学") {
  state.sleeping = Boolean(sleeping);
  if (els.sleepStateBadge) {
    setResourceBadge(els.sleepStateBadge, state.sleeping ? "warn" : "ok", state.sleeping ? "待机中" : "守候中");
  }
  if (els.wakeWordHint) {
    els.wakeWordHint.textContent = state.sleeping
      ? `麦克风保持低功耗守候；说“${phrase}”唤醒。`
      : `唤醒词：${phrase} · 可在语音会话中直接进入待机。`;
  }
  if (els.sleepWakeLabel) els.sleepWakeLabel.textContent = state.sleeping ? "恢复守候" : "进入待机";
  if (els.sleepWakeBtn) {
    els.sleepWakeBtn.disabled = !isRealtimeSocketOpen() || state.serviceBusy;
    const icon = els.sleepWakeBtn.querySelector(".material-symbols-rounded");
    if (icon) icon.textContent = state.sleeping ? "waking_up" : "bedtime";
  }
}

async function toggleStandby() {
  if (!window.desktopApp.setVoiceSleeping || !isRealtimeSocketOpen()) return;
  const nextSleeping = !state.sleeping;
  els.sleepWakeBtn.disabled = true;
  try {
    const result = await window.desktopApp.setVoiceSleeping(nextSleeping);
    renderStandbyState(Boolean(result.sleeping), result.wake_word_phrase);
    appendLog("assistant.sleep_state", { sleeping: Boolean(result.sleeping), wake_word_phrase: result.wake_word_phrase });
  } catch (error) {
    appendLog("assistant.sleep_state_error", String(error));
    renderStandbyState(state.sleeping);
  }
}

function clearVisualOverride() {
  if (state.visual.overrideTimer) {
    clearTimeout(state.visual.overrideTimer);
    state.visual.overrideTimer = null;
  }
  state.visual.overridePriority = -1;
  state.visual.overrideSource = "";
  state.visual.overrideToken += 1;
}

function setOrbMode(mode, caption) {
  const normalized = mode || "idle";
  state.visual.baseMode = normalized;
  state.visual.baseCaption = caption || "";
  if (VISUAL_OVERRIDE_PREEMPT_MODES.has(normalized)) {
    clearVisualOverride();
  }
  if (state.visual.overridePriority >= 0) {
    return;
  }
  renderOrbMode(normalized, caption);
}

function projectVisualState(message) {
  const visualMode = String(message.state || "").trim().toLowerCase();
  if (!visualMode) return;
  const priority = Math.max(0, Math.min(100, Number(message.priority) || 50));
  const source = String(message.source || "agent");
  if (state.visual.overridePriority > priority && state.visual.overrideSource !== source) return;
  clearVisualOverride();
  state.visual.overridePriority = priority;
  state.visual.overrideSource = source;
  const token = state.visual.overrideToken;
  renderOrbMode(visualMode, `${source} · ${message.phase || "active"}`, message.effect);
  const requestedDuration = Number(message.duration_ms);
  if (!Number.isFinite(requestedDuration) || requestedDuration <= 0) {
    return;
  }
  const durationMs = Math.max(250, Math.min(10_000, requestedDuration));
  state.visual.overrideTimer = window.setTimeout(() => {
    if (state.visual.overrideToken !== token) return;
    clearVisualOverride();
    renderOrbMode(state.visual.baseMode, state.visual.baseCaption);
  }, durationMs);
}

function setFlowStep(el, stateName) {
  if (!el) {
    return;
  }

  el.className = "flow-step";
  if (stateName) {
    el.classList.add(`flow-step--${stateName}`);
  }
}

function setTurnPhase(phase) {
  state.phase = phase;
  const done = "done";
  const active = "active";

  setFlowStep(els.flowListening, "");
  setFlowStep(els.flowSpeechEnd, "");
  setFlowStep(els.flowAsr, "");
  setFlowStep(els.flowLlm, "");

  if (phase === "idle") {
    setConversationStage("user", "Idle");
    setConversationStage("assistant", "Idle");
    return;
  }

  if (phase === "listening") {
    setFlowStep(els.flowListening, active);
    setConversationStage("user", "Listening", "active");
    setConversationStage("assistant", "Idle");
    return;
  }

  if (phase === "speech-ended") {
    setFlowStep(els.flowListening, done);
    setFlowStep(els.flowSpeechEnd, active);
    setConversationStage("user", "Speech End", "active");
    setConversationStage("assistant", "Idle");
    return;
  }

  if (phase === "asr") {
    setFlowStep(els.flowListening, done);
    setFlowStep(els.flowSpeechEnd, done);
    setFlowStep(els.flowAsr, active);
    setConversationStage("user", "ASR", "active");
    setConversationStage("assistant", "Waiting");
    return;
  }

  if (phase === "llm") {
    setFlowStep(els.flowListening, done);
    setFlowStep(els.flowSpeechEnd, done);
    setFlowStep(els.flowAsr, done);
    setFlowStep(els.flowLlm, active);
    setConversationStage("user", "Done", "done");
    setConversationStage("assistant", "LLM", "active");
    return;
  }

  if (phase === "completed") {
    setFlowStep(els.flowListening, done);
    setFlowStep(els.flowSpeechEnd, done);
    setFlowStep(els.flowAsr, done);
    setFlowStep(els.flowLlm, done);
    setConversationStage("user", "Done", "done");
    setConversationStage("assistant", "Done", "done");
  }
}

const LOG_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit"
});

function formatLogTimestamp(date = new Date()) {
  return LOG_TIME_FORMATTER.format(date);
}

function getLogTone(type) {
  const normalized = String(type || "").toLowerCase();

  if (/(error|failed|timeout|not_found)/.test(normalized)) {
    return "error";
  }

  if (/(missing|cleared|close|stop)/.test(normalized)) {
    return "warn";
  }

  if (/(ready|ok|saved|selected|configured)/.test(normalized)) {
    return "success";
  }

  return "info";
}

function logTypeLabel(type) {
  const labels = {
    "app.ready": "应用就绪",
    "health.ok": "服务健康",
    "health.error": "服务健康检查失败",
    "ws.open": "实时连接已打开",
    "ws.close": "实时连接已关闭",
    "ws.close_timeout": "实时连接关闭超时",
    "session.ready": "会话就绪",
    "server.ready": "语音服务就绪",
    "vad": "语音活动",
    "asr.started": "开始识别",
    "asr.completed": "识别完成",
    "asr.error": "识别失败",
    "assistant.started": "开始生成回复",
    "assistant.completed": "回复完成",
    "assistant.error": "回复失败",
    "assistant.audio.start": "开始播报",
    "assistant.audio.completed": "播报完成",
    "assistant.audio.error": "播报失败",
    "services.ready": "服务已启动",
    "services.stopped": "服务已停止",
    "extensions.status_error": "扩展状态失败",
    "extensions.netease.control": "音乐控制",
    "extensions.netease.control_error": "音乐控制失败",
    "extensions.netease.login_started": "网易云官方登录已启动",
    "extensions.netease.login_start_error": "网易云官方登录启动失败",
    "extensions.netease.login_command_copied": "网易云登录命令已复制",
    "extensions.netease.login_command_copy_error": "网易云登录命令复制失败",
    "assistant.sleep_state": "待机状态已更新",
    "assistant.sleep_state_error": "待机状态切换失败"
  };
  return labels[type] || String(type || "事件").replace(/[._-]+/g, " ");
}

function isImportantLog(type) {
  const normalized = String(type || "").toLowerCase();
  return !["vad", "assistant.audio.chunk", "process.output"].includes(normalized);
}

function renderLogEntries() {
  if (!els.eventLog) return;
  els.eventLog.replaceChildren();
  const entries = state.logFilter === "all"
    ? state.logEntries
    : state.logEntries.filter((item) => isImportantLog(item.type));
  for (const item of entries) {
    const entry = document.createElement("div");
    entry.className = `log-entry log-entry--${getLogTone(item.type)}`;
    const meta = document.createElement("div");
    meta.className = "log-entry__meta";
    const typeBadge = document.createElement("span");
    typeBadge.className = "log-entry__type";
    typeBadge.textContent = logTypeLabel(item.type);
    const timestamp = document.createElement("time");
    timestamp.className = "log-entry__time";
    timestamp.textContent = formatLogTimestamp(new Date(item.timestamp));
    const content = document.createElement("pre");
    content.textContent = item.safe;
    meta.append(typeBadge, timestamp);
    entry.append(meta, content);
    els.eventLog.appendChild(entry);
  }
}

function appendLog(type, payload) {
  if (!els.eventLog) return;
  const normalizedType = String(type || "message");
  if (normalizedType === "vad") {
    const speaking = Boolean(payload?.speaking);
    if (state.lastVadLog && state.lastVadLog.speaking === speaking) return;
    state.lastVadLog = { speaking, timestamp: Date.now() };
  }
  let displayPayload = payload;
  if (payload && payload.type === "assistant.audio.chunk") {
    displayPayload = {
      ...payload,
      data: `<base64 pcm_f32le ${payload.num_samples || 0} samples>`
    };
  }
  const safe = typeof displayPayload === "string" ? displayPayload : JSON.stringify(displayPayload, null, 2);
  state.logEntries.unshift({ type: normalizedType, safe, timestamp: Date.now() });
  if (state.logEntries.length > 160) state.logEntries.length = 160;
  renderLogEntries();
}

function renderLogCaptureState() {
  if (els.logCaptureToggle) {
    els.logCaptureToggle.checked = state.logCaptureEnabled;
  }
  if (!els.logCaptureHint) {
    return;
  }
  const captureLocation = state.turnCaptureDir || state.serviceLogsDir || "";
  els.logCaptureHint.textContent = state.logCaptureEnabled
    ? "已开启，将写入本次运行的服务日志与语音回合记录。"
    : "当前关闭，不会写入服务日志或用户音频。";
  els.logCaptureHint.title = captureLocation || "";
}

function applyVoiceLoggingState(loggingState) {
  if (!loggingState || typeof loggingState !== "object") {
    renderLogCaptureState();
    return;
  }
  state.logCaptureEnabled = Boolean(loggingState.enabled);
  state.serviceLogsDir = String(loggingState.logsDir || state.serviceLogsDir || "");
  state.turnCaptureDir = String(loggingState.turnCaptureDir || state.turnCaptureDir || "");
  renderLogCaptureState();
}

async function setVoiceLoggingEnabled(enabled) {
  const nextEnabled = Boolean(enabled);
  try {
    if (window.desktopApp.setVoiceLoggingEnabled) {
      const loggingState = await window.desktopApp.setVoiceLoggingEnabled(nextEnabled);
      applyVoiceLoggingState(loggingState);
    } else {
      state.logCaptureEnabled = nextEnabled;
      renderLogCaptureState();
    }
    if (isRealtimeSocketOpen()) {
      sendRealtimeJson({
        type: "logging.configure",
        enabled: state.logCaptureEnabled
      });
    }
  } catch (error) {
    appendLog("logging.capture_error", String(error));
    renderLogCaptureState();
  }
}

function setConnected(connected) {
  const voiceConnected = connected && state.sessionMode === "voice";
  els.connectBtn.disabled = voiceConnected || state.serviceBusy;
  els.disconnectBtn.disabled = (!connected && !state.serviceBusy) || state.serviceBusy;
  els.clearContextBtn.disabled = !connected || state.serviceBusy;
  renderStandbyState(state.sleeping);
  updateTextComposerState();
}

function applyBackendConfig(backendConfig) {
  const previousBridgeUrl = state.backend.bridgeUrl;
  state.backend = {
    ...state.backend,
    ...backendConfig,
    bridgeUrl: String(backendConfig.bridgeUrl || state.backend.bridgeUrl || "").replace(/\/+$/, "")
  };
  els.httpBase.textContent = state.backend.httpBase || "未配置";
  els.wsUrl.textContent = state.backend.wsUrl || "未配置";
  if (els.bridgeBase) els.bridgeBase.textContent = state.backend.bridgeUrl || "未连接";
  if (els.runtimeModel) els.runtimeModel.textContent = state.backend.llmModel || "未配置";
  updateLlmApiDisplay();
  updateTtsStatus();
  renderStandbyState(state.sleeping);
  if (state.backend.bridgeUrl && state.backend.bridgeUrl !== previousBridgeUrl) {
    void connectTaskEvents();
    void loadSessions();
  }
}

function setServiceBusy(busy) {
  state.serviceBusy = busy;
  setConnected(Boolean(state.ws));
}

async function enableVoiceInput() {
  if (isVoiceSessionActive() && state.micStream) {
    return true;
  }

  setServiceBusy(true);
  setBackendState("Preparing Audio", "warn");
  setOrbMode("", "正在请求麦克风权限…");

  try {
    await ensureMicrophone();
    state.sessionMode = "voice";
    setConnected(Boolean(state.ws));
    setBackendState("WebSocket Live", "live");
    if (!hasActiveTurn()) {
      setTurnPhase("listening");
      setOrbMode("live", "麦克风已就绪，等待你说话。");
    } else {
      setOrbMode("live", "麦克风已就绪，可以随时打断播报。");
    }
    return true;
  } catch (error) {
    appendLog("mic.error", String(error));
    setBackendState("Microphone Error", "warn");
    setOrbMode("", "麦克风权限获取失败。");
    return false;
  } finally {
    setServiceBusy(false);
  }
}

async function ensurePlaybackContext() {
  if (!state.playbackContext || state.playbackContext.state === "closed") {
    state.playbackContext = new AudioContext();
    const analyser = state.playbackContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    analyser.connect(state.playbackContext.destination);
    state.playbackAnalyser = analyser;
    window.__ttsAudioAnalyser = analyser;
    state.playbackNextTime = 0;
  }
  if (state.playbackContext.state === "suspended") {
    await state.playbackContext.resume();
  }
  return state.playbackContext;
}

function decodeBase64PcmF32(data) {
  const binary = atob(data || "");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Float32Array(bytes.buffer);
}

async function playPcmF32Chunk(data, sampleRate) {
  const audioContext = await ensurePlaybackContext();
  const pcm = decodeBase64PcmF32(data);
  if (!pcm.length) {
    return;
  }

  const buffer = audioContext.createBuffer(1, pcm.length, sampleRate || 44100);
  buffer.copyToChannel(pcm, 0);

  const source = audioContext.createBufferSource();
  source.buffer = buffer;
  source.connect(state.playbackAnalyser || audioContext.destination);
  state.playbackSources.add(source);
  source.onended = () => {
    state.playbackSources.delete(source);
    settleAssistantVisualAfterPlayback();
  };

  const startAt = Math.max(audioContext.currentTime + 0.02, state.playbackNextTime || 0);
  source.start(startAt);
  state.playbackNextTime = startAt + buffer.duration;
}

function stopPlaybackQueue() {
  state.assistantTurnCompleted = false;
  for (const source of state.playbackSources) {
    try {
      source.stop();
    } catch (_) {
      // Already stopped or not yet started.
    }
  }
  state.playbackSources.clear();
  if (state.playbackContext && state.playbackContext.state !== "closed") {
    state.playbackNextTime = state.playbackContext.currentTime;
  } else {
    state.playbackNextTime = 0;
  }
}

async function releasePlayback() {
  stopPlaybackQueue();
  state.playbackNextTime = 0;
  if (state.playbackAnalyser) {
    try {
      state.playbackAnalyser.disconnect();
    } catch (_) {
      // Ignore analyser disconnect failures during shutdown.
    }
    state.playbackAnalyser = null;
  }
  window.__ttsAudioAnalyser = null;
  if (state.playbackContext) {
    try {
      await state.playbackContext.close();
    } catch (_) {
      // Ignore close failures during shutdown.
    }
    state.playbackContext = null;
  }
}

async function ensureMicrophone() {
  if (state.micStream && state.micContext && state.micProcessor && state.micSource) {
    return;
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    }
  });

  const audioContext = new AudioContext({ sampleRate: REALTIME_CAPTURE_SAMPLE_RATE });
  await audioContext.resume();
  const source = audioContext.createMediaStreamSource(stream);
  const processor = audioContext.createScriptProcessor(4096, 1, 1);

  processor.onaudioprocess = (event) => {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    const input = event.inputBuffer.getChannelData(0);
    // Chromium normally honors the requested 16 kHz context, but some audio
    // drivers keep the device rate at 44.1/48 kHz. The backend always receives
    // PCM16 at 16 kHz, so convert explicitly whenever that negotiation differs.
    const pcmInput = resamplePcm(input, audioContext.sampleRate, REALTIME_CAPTURE_SAMPLE_RATE);
    const pcm = new Int16Array(pcmInput.length);
    for (let i = 0; i < pcmInput.length; i += 1) {
      const sample = Math.max(-1, Math.min(1, pcmInput[i]));
      pcm[i] = sample < 0 ? sample * 32768 : sample * 32767;
    }
    state.ws.send(pcm.buffer);
  };

  source.connect(processor);
  processor.connect(audioContext.destination);

  state.micStream = stream;
  state.micContext = audioContext;
  state.micSource = source;
  state.micProcessor = processor;
}

function resamplePcm(samples, inputSampleRate, outputSampleRate) {
  if (!samples.length || inputSampleRate === outputSampleRate) {
    return samples;
  }

  const outputLength = Math.max(1, Math.round(samples.length * outputSampleRate / inputSampleRate));
  const output = new Float32Array(outputLength);
  const ratio = inputSampleRate / outputSampleRate;
  for (let index = 0; index < outputLength; index += 1) {
    const sourceIndex = index * ratio;
    const left = Math.min(Math.floor(sourceIndex), samples.length - 1);
    const right = Math.min(left + 1, samples.length - 1);
    const fraction = sourceIndex - left;
    output[index] = samples[left] + (samples[right] - samples[left]) * fraction;
  }
  return output;
}

async function releaseMicrophone() {
  if (state.micProcessor) {
    state.micProcessor.disconnect();
    state.micProcessor.onaudioprocess = null;
    state.micProcessor = null;
  }
  if (state.micSource) {
    state.micSource.disconnect();
    state.micSource = null;
  }
  if (state.micContext) {
    try {
      await state.micContext.close();
    } catch (_) {
      // Ignore close failures during shutdown.
    }
    state.micContext = null;
  }
  if (state.micStream) {
    for (const track of state.micStream.getTracks()) {
      track.stop();
    }
    state.micStream = null;
  }
}

async function bootstrap() {
  const [appInfo, backendConfig] = await Promise.all([
    window.desktopApp.getInfo(),
    window.desktopApp.getBackendConfig()
  ]);

  applyBackendConfig(backendConfig);
  if (window.desktopApp.setVoiceLoggingEnabled) {
    try {
      const loggingState = await window.desktopApp.setVoiceLoggingEnabled(false);
      applyVoiceLoggingState(loggingState);
    } catch (error) {
      appendLog("logging.capture_init_error", String(error));
      renderLogCaptureState();
    }
  } else {
    renderLogCaptureState();
  }
  els.appVersion.textContent = `Jarvis ${appInfo.version}`;
  appendLog("app.ready", { appInfo, backendConfig });
  if (window.desktopApp.onVoiceServicesEvent) {
    window.desktopApp.onVoiceServicesEvent((event) => {
      appendLog(`services.${event.type}`, event);
      if (event.type === "logging.capture_changed") {
        applyVoiceLoggingState(event);
      }
      if (event.type === "process.output" && state.serviceBusy) {
        setBackendState(`${event.service} Starting`, "warn");
      } else if (event.type === "warmup.begin" && state.serviceBusy) {
        setBackendState("Warming Models", "warn");
        setOrbMode("", "正在预热语音识别和合成，完成后即可开始。");
      } else if (event.type === "warmup.completed" && state.serviceBusy) {
        const totalMs = Number(event.total_ms);
        const asrMs = Number(event.asr_inference_ms);
        const ttsMs = Number(event.tts_inference_ms);
        const totalSummary = Number.isFinite(totalMs) ? `${Math.round(totalMs)} 毫秒` : "已完成";
        const detailSummary = [
          Number.isFinite(asrMs) ? `ASR ${Math.round(asrMs)} ms` : "",
          Number.isFinite(ttsMs) ? `TTS ${Math.round(ttsMs)} ms` : "",
        ].filter(Boolean).join(", ");
        setBackendState("Models Warmed", "ok");
        setOrbMode("live", `${detailSummary ? `${detailSummary}。` : ""}语音预热${totalSummary}，正在打开麦克风。`);
      } else if (event.type === "warmup.error" && state.serviceBusy) {
        setBackendState("Warmup Failed", "warn");
        setOrbMode("", event.message || "语音识别或合成预热失败。");
      }
    });
  }
  await loadLlmConfig();
  await refreshAssetsRoot();
  await detectResources();
  void loadSessions();
  await refreshLoraCatalog().catch((error) => appendLog("tts.lora.catalog_error", String(error)));
  await loadTtsConfigFromStorage();
  enhanceNativeSelect(els.ttsModelVersion);
  enhanceNativeSelect(els.ttsLoraSelect);
  // Extension diagnostics are deliberately best-effort. They must never gate
  // microphone access or the first realtime turn.
  void loadExtensionCatalog();
  setTextComposerLoading(false);
  updateTextComposerState();
  setConnected(false);
  renderStandbyState(false);
}

function handleRealtimeMessage(message) {
  appendLog(message.type || "message", message);

  switch (message.type) {
    case "session.ready":
      state.sessionReady = true;
      state.textInputEnabled = true;
      setTextComposerLoading(false);
      setBackendState("WebSocket Live", "live");
      setOrbMode("live", getReadyOrbMessage());
      setTurnPhase(getReadyTurnPhase());
      schedulePendingTextFlush("session.ready", 0);
      if (state.autoStartPending) {
        state.autoStartPending = false;
        void window.desktopApp.hideWindow?.();
      }
      break;
    case "assistant.sleep_state":
      renderStandbyState(Boolean(message.sleeping), message.wake_word_phrase);
      if (message.sleeping) {
        setOrbMode("sleeping", `已进入待机，说“${message.wake_word_phrase || "小爱同学"}”唤醒。`);
      }
      break;
    case "assistant.awake":
      renderStandbyState(false, message.wake_word_phrase);
      stopPlaybackQueue();
      setTurnPhase("listening");
      setOrbMode("waking", "已唤醒，正在听你说话。");
      break;
    case "server.ready":
      setBackendState("WebSocket Live", "live");
      setOrbMode("live", "实时通道已连接。");
      break;
    case "vad":
      if (message.speaking) {
        state.speechActive = true;
        if (state.phase === "llm" || state.playbackSources.size > 0) {
          stopPlaybackQueue();
          setTurnPhase("listening");
          setConversationStage("assistant", "Interrupted", "warn");
          setOrbMode("listening", "检测到你说话，已打断当前播报。");
        }
        if (state.phase === "idle" || state.phase === "completed" || state.phase === "listening") {
          setTurnPhase("listening");
        }
        setOrbMode("listening", "检测到你正在说话。");
      } else if (state.speechActive && state.phase === "listening") {
        state.speechActive = false;
        setTurnPhase("speech-ended");
        setOrbMode("receiving", "语音结束，正在识别内容。");
      } else if (state.phase === "idle" || state.phase === "completed" || state.phase === "listening") {
        setOrbMode("live", "等待下一段语音。");
      }
      break;
    case "asr.started":
      state.speechActive = false;
      state.currentAssistantMessageId = null;
      beginConversationMessage("user", "正在识别…", "ASR", "active");
      setTurnPhase("asr");
      setOrbMode("dictating", "语音已捕获，正在转录。");
      break;
    case "visual.state":
      projectVisualState(message);
      break;
    case "asr.completed":
    case "user_text":
      setConversationText("user", message.text || "", "Done", "done");
      break;
    case "assistant.started":
    case "generating":
      if (isSettledRealtimeAssistantMessage(message) || isMismatchedRealtimeAssistantMessage(message)) {
        break;
      }
      startRealtimeResponseTimer(realtimeAssistantRequestId(message));
      state.assistantTurnCompleted = false;
      if (state.pendingTextRequest?.dispatched) {
        clearPendingTextRequest();
      }
      if (!getCurrentConversationMessage("assistant")) {
        beginConversationMessage("assistant", "", "LLM", "active");
      }
      setTurnPhase("llm");
      setOrbMode("thinking", "正在生成回应…");
      break;
    case "assistant.delta":
      if (isSettledRealtimeAssistantMessage(message) || isMismatchedRealtimeAssistantMessage(message)) {
        break;
      }
      appendConversationText("assistant", message.text);
      if (state.playbackSources.size === 0) {
        setOrbMode("working", "正在组织回应。");
      }
      break;
    case "text":
      if (isSettledRealtimeAssistantMessage(message) || isMismatchedRealtimeAssistantMessage(message)) {
        break;
      }
      appendConversationText("assistant", message.content);
      if (state.playbackSources.size === 0) {
        setOrbMode("working", "正在组织回应。");
      }
      break;
    case "assistant.audio.start":
      if (isSettledRealtimeAssistantMessage(message) || isMismatchedRealtimeAssistantMessage(message)) {
        break;
      }
      void ensurePlaybackContext();
      setConversationStage("assistant", "Speaking", "active");
      setOrbMode("speaking", "语音播报已开始。");
      break;
    case "assistant.audio.chunk":
      if (isSettledRealtimeAssistantMessage(message) || isMismatchedRealtimeAssistantMessage(message)) {
        break;
      }
      void playPcmF32Chunk(message.data, message.sample_rate).catch((error) => {
        appendLog("audio.play_error", String(error));
      });
      break;
    case "assistant.audio.completed":
      if (isSettledRealtimeAssistantMessage(message) || isMismatchedRealtimeAssistantMessage(message)) {
        break;
      }
      if (message.interrupted) {
        stopPlaybackQueue();
      } else {
        // This completes one streamed TTS segment, not audible playback of the
        // whole turn. Scheduled Web Audio sources still own speaking state.
        setOrbMode("speaking", "正在播放语音。");
      }
      setConversationStage(
        "assistant",
        message.interrupted ? "Interrupted" : "Speaking",
        message.interrupted ? "warn" : "active"
      );
      break;
    case "assistant.audio.error":
      if (isSettledRealtimeAssistantMessage(message) || isMismatchedRealtimeAssistantMessage(message)) {
        break;
      }
      rememberRealtimeRequestId(message.assistant_request_id || message.request_id);
      clearRealtimeResponseTimer();
      if (state.pendingTextRequest?.dispatched) {
        state.pendingTextRequest.dispatched = false;
      }
      stopPlaybackQueue();
      setConversationStage("assistant", "Audio Error", "warn");
      setOrbMode("error", "语音合成失败。");
      break;
    case "tts.configured":
      appendLog("tts.configured", message);
      projectVisualState({ state: "notifying", source: "tts", phase: "configured", duration_ms: 900, priority: 35 });
      break;
    case "logging.configured":
      applyVoiceLoggingState({
        enabled: message.enabled,
        turnCaptureDir: message.capture_dir
      });
      break;
    case "assistant.completed":
    case "done":
      if (isSettledRealtimeAssistantMessage(message) || isMismatchedRealtimeAssistantMessage(message)) {
        break;
      }
      rememberRealtimeRequestId(message.assistant_request_id || message.request_id);
      clearRealtimeResponseTimer();
      state.assistantTurnCompleted = !message.interrupted;
      if (message.interrupted) {
        stopPlaybackQueue();
        setTurnPhase(getReadyTurnPhase());
        setConversationStage("assistant", "Interrupted", "warn");
        setOrbMode(getReadyOrbMode(), "已打断，可以继续下一回合。");
        schedulePendingTextFlush("assistant.completed.interrupted", 80);
      } else {
        const assistantMessage = getCurrentConversationMessage("assistant");
        if (message.text && (!assistantMessage || !(assistantMessage.text || "").trim())) {
          setConversationText("assistant", message.text, "Done", "done");
        } else if (assistantMessage && !(assistantMessage.text || "").trim()) {
          setConversationText("assistant", "模型没有返回可播报文本。", "Error", "warn");
          setBackendState("LLM Empty", "warn");
          setOrbMode("error", "模型没有返回可播报文本，请检查模型配置。");
          break;
        }
        setTurnPhase("completed");
        if (state.playbackSources.size > 0) {
          setConversationStage("assistant", "Speaking", "active");
          setOrbMode("speaking", "文本已完成，正在播完剩余语音。");
        } else {
          settleAssistantVisualAfterPlayback();
        }
        schedulePendingTextFlush("assistant.completed", 0);
      }
      break;
    case "assistant.error":
      if (isSettledRealtimeAssistantMessage(message) || isMismatchedRealtimeAssistantMessage(message)) {
        break;
      }
      rememberRealtimeRequestId(message.assistant_request_id || message.request_id);
      clearRealtimeResponseTimer();
      if (state.pendingTextRequest?.dispatched) {
        state.pendingTextRequest.dispatched = false;
      }
      stopPlaybackQueue();
      setTurnPhase(getReadyTurnPhase());
      setConversationText("assistant", `模型错误：${message.message || "未知错误"}`, "Error", "warn");
      setBackendState("LLM Error", "warn");
      setOrbMode(
        "error",
        state.llm.mode === "api"
          ? "模型请求失败，请检查云端接口地址、密钥和模型 ID。"
          : "模型请求失败，请检查本地模型服务。"
      );
      schedulePendingTextFlush("assistant.error", 120);
      break;
    case "asr.error":
      clearRealtimeResponseTimer();
      setTurnPhase(getReadyTurnPhase());
      setConversationText("user", `识别错误：${message.message || "未知错误"}`, "Error", "warn");
      setBackendState("ASR Error", "warn");
      setOrbMode("error", "语音识别失败。");
      schedulePendingTextFlush("asr.error", 120);
      break;
    case "interrupt.ack":
      rememberRealtimeRequestId(message.interrupted_request_id);
      clearRealtimeResponseTimer();
      state.textInterruptPending = false;
      if (message.accepted) {
        stopPlaybackQueue();
        setTurnPhase(getReadyTurnPhase());
        setConversationStage("assistant", "Interrupted", "warn");
        setOrbMode(getReadyOrbMode(), "打断已确认，准备下一回合。");
        schedulePendingTextFlush("interrupt.ack", 180);
      } else {
        setOrbMode("live", "打断已确认。");
        schedulePendingTextFlush("interrupt.ack.noop", 0);
      }
      updateTextComposerState();
      break;
    case "error":
      if (retryPendingTextAfterBusyError(message)) {
        break;
      }
      if (shouldSuppressBusyBackendError(message)) {
        appendLog("backend.busy_ignored", {
          message: message.message || "",
          phase: state.phase,
          speechActive: state.speechActive
        });
        setOrbMode("listening", "上一回合正在收尾，等待新的语音回合。");
        break;
      }
      clearRealtimeResponseTimer();
      stopPlaybackQueue();
      setTurnPhase(getReadyTurnPhase());
      setConversationText("assistant", `语音服务错误：${message.message || "未知错误"}`, "Error", "warn");
      setBackendState("Backend Error", "warn");
      setOrbMode("error", "语音服务返回错误。");
      break;
    default:
      break;
  }
}

async function connectRealtime(options = {}) {
  const withMicrophone = options.withMicrophone !== false;
  if (!state.backend.wsUrl || state.serviceBusy) {
    return false;
  }
  if (state.ws) {
    if (withMicrophone) {
      return enableVoiceInput();
    }
    return true;
  }

  state.sessionMode = withMicrophone ? "voice" : "text";
  state.sessionReady = false;
  state.textInputEnabled = false;
  setTextComposerLoading(true);
  updateTextComposerState();

  try {
    await ensurePlaybackContext();
    appendLog("audio.playback_ready", { state: state.playbackContext?.state || "unknown" });
  } catch (error) {
    appendLog("audio.context_error", String(error));
    setBackendState("Audio Output Error", "warn");
    setOrbMode("error", "扬声器初始化失败。");
    setTextComposerLoading(false);
    restorePendingTextDraft();
    return false;
  }

  setServiceBusy(true);
  setBackendState("Starting Services", "warn");
  setOrbMode(
    "loading",
    state.llm.mode === "api"
      ? "正在启动云端模型实时服务…"
      : "正在启动本地模型和实时服务…"
  );

  try {
    if (window.desktopApp.startVoiceServices) {
      const services = await window.desktopApp.startVoiceServices(state.ttsOptions);
      appendLog("services.ready", services);
      if (services.backend) {
        applyBackendConfig(services.backend);
      }
    }
    await refreshLoraCatalog().catch((error) => appendLog("tts.lora.catalog_error", String(error)));
  } catch (error) {
    appendLog("services.start_error", String(error));
    setBackendState("Service Start Failed", "warn");
    setOrbMode("error", "语音服务启动失败，请查看运行日志。");
    setServiceBusy(false);
    setTextComposerLoading(false);
    restorePendingTextDraft();
    return false;
  }

  if (withMicrophone) {
    setBackendState("Preparing Audio", "warn");
    setOrbMode("", "服务已就绪，正在请求麦克风权限…");

    try {
      await ensureMicrophone();
    } catch (error) {
      appendLog("mic.error", String(error));
      setBackendState("Microphone Error", "warn");
      setOrbMode("error", "麦克风权限获取失败。");
      if (window.desktopApp.stopVoiceServices) {
        await window.desktopApp.stopVoiceServices().catch((stopError) => appendLog("services.stop_error", String(stopError)));
      }
      setServiceBusy(false);
      setTextComposerLoading(false);
      restorePendingTextDraft();
      return false;
    }
  }

  setBackendState("Opening WebSocket", "warn");
  setOrbMode("", withMicrophone ? "麦克风已就绪，正在打开实时通道…" : "服务已就绪，正在打开文字会话…");

  const ws = new WebSocket(state.backend.wsUrl);
  state.ws = ws;
  ws.binaryType = "arraybuffer";
  setTurnPhase("idle");

  ws.onopen = () => {
    setServiceBusy(false);
    setConnected(true);
    appendLog("ws.open", { url: state.backend.wsUrl });
    setTurnPhase(getReadyTurnPhase());
    setOrbMode("live", withMicrophone ? "实时会话已打开，等待你说话。" : "实时文字会话已打开。");
    applyTtsOptions(false);
    ws.send(JSON.stringify({
      type: "session.start",
      client: "electron-shell",
      session_id: getPersistentSessionId(),
      tts_options: state.ttsOptions,
      logging_enabled: state.logCaptureEnabled
    }));
  };

  ws.onmessage = (event) => {
    try {
      const message = JSON.parse(event.data);
      handleRealtimeMessage(message);
    } catch (error) {
      appendLog("ws.parse_error", String(error));
    }
  };

  ws.onerror = () => {
    rememberRealtimeRequestId(state.realtimeResponseRequestId);
    clearRealtimeResponseTimer();
    setServiceBusy(false);
    setTextComposerLoading(false);
    setBackendState("WebSocket Error", "warn");
    setOrbMode("error", "实时通道连接失败。");
  };

  ws.onclose = async () => {
    rememberRealtimeRequestId(state.realtimeResponseRequestId);
    clearRealtimeResponseTimer();
    appendLog("ws.close", { url: state.backend.wsUrl });
    state.ws = null;
    state.speechActive = false;
    state.sessionReady = false;
    state.sessionMode = "idle";
    state.textInputEnabled = false;
    state.textInterruptPending = false;
    setTextComposerLoading(false);
    restorePendingTextDraft();
    setTurnPhase("idle");
    setConnected(false);
    setBackendState("Backend Offline", "warn");
    setOrbMode("error", "实时通道已关闭。");
    await releaseMicrophone();
    await releasePlayback();
  };
  return true;
}

async function closeRealtimeSocket() {
  if (state.ws) {
    const ws = state.ws;
    const closed = await new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      };
      const timer = setTimeout(() => finish(false), 3000);
      const originalOnClose = ws.onclose;
      ws.onclose = async (event) => {
        if (originalOnClose) {
          await originalOnClose.call(ws, event);
        }
        finish(true);
      };
      try {
        ws.send(JSON.stringify({ type: "session.stop" }));
      } catch (_) {
        // Ignore close-path send failures.
      }
      ws.close();
    });
    if (!closed && state.ws === ws) {
      rememberRealtimeRequestId(state.realtimeResponseRequestId);
      clearRealtimeResponseTimer();
      appendLog("ws.close_timeout", { url: state.backend.wsUrl });
      state.ws = null;
      state.speechActive = false;
      state.sessionReady = false;
      state.sessionMode = "idle";
      state.textInputEnabled = false;
      state.textInterruptPending = false;
      setTextComposerLoading(false);
      restorePendingTextDraft();
      setTurnPhase("idle");
      setConnected(false);
      await releaseMicrophone();
      await releasePlayback();
    }
    return;
  }
  await releaseMicrophone();
  await releasePlayback();
}

async function disconnectRealtime() {
  if (state.serviceBusy) {
    return;
  }

  setServiceBusy(true);
  clearPendingTextRequest();
  state.sessionReady = false;
  state.sessionMode = "idle";
  state.textInputEnabled = false;
  setTextComposerLoading(false);
  setBackendState("Stopping Session", "warn");
  setOrbMode("stopping", "正在停止实时会话和语音服务…");
  clearConversation();

  try {
    await closeRealtimeSocket();
    if (window.desktopApp.stopVoiceServices) {
      const services = await window.desktopApp.stopVoiceServices();
      appendLog("services.stopped", services);
    }
    setBackendState("Services Stopped", "warn");
    setOrbMode("", "语音会话已停止，托管服务已清理。");
  } catch (error) {
    appendLog("services.stop_error", String(error));
    setBackendState("Stop Failed", "warn");
    setOrbMode("error", "语音服务没有正常停止。");
  } finally {
    setServiceBusy(false);
    setConnected(false);
  }
}

async function startAutomaticVoiceSession() {
  state.autoStartPending = true;
  const started = await connectRealtime({ withMicrophone: true });
  if (!started) {
    state.autoStartPending = false;
  }
}

els.minBtn.addEventListener("click", () => window.desktopWindow.minimize());
els.maxBtn.addEventListener("click", () => window.desktopWindow.toggleMaximize());
els.closeBtn.addEventListener("click", () => window.desktopWindow.close());
els.detectResourcesBtn.addEventListener("click", () => void detectResources());
els.sessionSelect?.addEventListener("change", (event) => void switchPersistentSession(event.target.value));
els.sessionNewBtn?.addEventListener("click", () => void createPersistentSession());
els.sessionRenameBtn?.addEventListener("click", () => void renamePersistentSession());
els.sessionRebaseBtn?.addEventListener("click", () => void rebasePersistentSession());
els.connectBtn.addEventListener("click", connectRealtime);
els.disconnectBtn.addEventListener("click", () => void disconnectRealtime());
els.clearContextBtn.addEventListener("click", clearContext);
els.logCaptureToggle?.addEventListener("change", (event) => {
  void setVoiceLoggingEnabled(event.target.checked);
});
els.openServiceLogsBtn.addEventListener("click", () => {
  window.desktopApp.openVoiceServicesLogFolder().catch((error) => appendLog("services.open_log_folder_error", String(error)));
});
els.clearLogBtn?.addEventListener("click", () => {
  state.logEntries = [];
  state.lastVadLog = null;
  renderLogEntries();
});
for (const filterButton of els.logFilterButtons) {
  filterButton.addEventListener("click", () => {
    state.logFilter = filterButton.dataset.logFilter === "all" ? "all" : "important";
    for (const button of els.logFilterButtons) {
      const active = button === filterButton;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
    renderLogEntries();
  });
}
els.extensionCatalog?.addEventListener("click", (event) => {
  const loginStart = event.target.closest("[data-start-netease-login]");
  if (loginStart) {
    void startNeteaseLogin(loginStart);
    return;
  }
  const loginCopy = event.target.closest("[data-copy-netease-login]");
  if (loginCopy) {
    void copyNeteaseLoginCommand(loginCopy);
    return;
  }
  const refresh = event.target.closest("[data-extension-refresh]");
  if (refresh) {
    void loadExtensionCatalog();
    return;
  }
  const control = event.target.closest("[data-music-action]");
  if (control && !control.disabled) void controlNeteaseMusic(control.dataset.musicAction);
});
els.backgroundTaskList?.addEventListener("click", (event) => {
  const cancel = event.target.closest("[data-task-cancel]");
  if (cancel) void cancelBackgroundTask(cancel.dataset.taskCancel, cancel);
});
els.extensionCatalog?.addEventListener("input", (event) => {
  const slider = event.target.closest("[data-music-volume]");
  if (!slider) return;
  const output = document.getElementById("musicVolumeValue");
  if (output) output.value = slider.value;
});
els.extensionCatalog?.addEventListener("change", (event) => {
  const slider = event.target.closest("[data-music-volume]");
  if (slider && !slider.disabled) void controlNeteaseMusic("volume", { level: Number(slider.value) });
});

els.sleepWakeBtn?.addEventListener("click", () => {
  void toggleStandby();
});
els.pointerFollowToggle?.addEventListener("change", (event) => {
  applyPointerFollowPreference(event.target.checked);
});
window.addEventListener("whispera:visual-ready", restorePointerFollowPreference, { once: false });
restorePointerFollowPreference();
els.browseModelBtn.addEventListener("click", () => void browseForModel());
els.applyLlmBtn.addEventListener("click", () => void applyLlmConfig());
els.llmModeLocalBtn.addEventListener("click", () => setLlmMode("local", { persist: true }));
els.llmModeApiBtn.addEventListener("click", () => setLlmMode("api", { persist: true }));
els.browseAudioBtn.addEventListener("click", () => void browseForAudio());
els.browseAssetsRootBtn.addEventListener("click", () => void browseForAssetsRoot());
els.resetAssetsRootBtn.addEventListener("click", () => void resetAssetsRoot());
els.refreshLoraBtn.addEventListener("click", () => {
  refreshLoraCatalog().catch((error) => appendLog("tts.lora.catalog_error", String(error)));
});
els.applyTtsBtn.addEventListener("click", () => applyTtsOptions(true));
els.ttsModelVersion.addEventListener("change", () => applyTtsOptions(false));
els.ttsLoraSelect.addEventListener("change", () => applyTtsOptions(true));
els.promptAudioPath.addEventListener("input", () => applyTtsOptions(false));
els.promptAudioPath.addEventListener("change", () => applyTtsOptions(false));
els.promptText.addEventListener("change", () => applyTtsOptions(false));
els.ttsCfgValue.addEventListener("change", () => applyTtsOptions(false));
els.ttsInferenceTimesteps.addEventListener("change", () => applyTtsOptions(false));
els.ttsSeed.addEventListener("change", () => applyTtsOptions(false));
for (const tab of els.toolTabs) {
  tab.addEventListener("click", () => setActiveToolPanel(tab.dataset.panelTarget));
}
els.textPromptInput.addEventListener("input", updateTextComposerState);
els.textPromptInput.addEventListener("compositionstart", () => {
  state.textInputComposing = true;
  updateTextComposerState();
});
els.textPromptInput.addEventListener("compositionend", () => {
  state.textInputComposing = false;
  updateTextComposerState();
});
els.textComposer.addEventListener("submit", handleTextComposerSubmit);

bootstrap()
  .then(() => startAutomaticVoiceSession())
  .catch((error) => {
    appendLog("bootstrap.error", String(error));
  });
