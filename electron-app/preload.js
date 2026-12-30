// The Tauri host provides these bindings before the renderer loads.
const { contextBridge, ipcRenderer } = require("electron");
let lastWake = 0;
window.addEventListener("pointerdown", () => {
  if (Date.now() - lastWake < 30000) return;
  lastWake = Date.now();
  ipcRenderer.send("resident:prepare");
}, {capture:true,passive:true});

// Release composited surfaces without unloading the document, drafts or audio.
ipcRenderer.on("resident:visuals", (_event, visible) => {
  const root = document.documentElement;
  if (!root) return;
  if (visible) root.style.removeProperty("content-visibility");
  else root.style.contentVisibility = "hidden";
});

contextBridge.exposeInMainWorld("desktopWindow", {
  onPointer: (callback) => {
    const listener = (_event, point) => callback(point);
    ipcRenderer.on("character:pointer", listener);
    ipcRenderer.send("character:follow", true);
    return () => {
      ipcRenderer.removeListener("character:pointer", listener);
      ipcRenderer.send("character:follow", false);
    };
  },
  minimize: () => ipcRenderer.invoke("window:minimize"),
  toggleMaximize: () => ipcRenderer.invoke("window:toggle-maximize"),
  close: () => ipcRenderer.invoke("window:close"),
  isMaximized: () => ipcRenderer.invoke("window:is-maximized")
});

contextBridge.exposeInMainWorld("desktopApp", {
  hideWindow: () => ipcRenderer.invoke("app:hide-window"),
  getInfo: () => ipcRenderer.invoke("app:get-info"),
  getBackendConfig: () => ipcRenderer.invoke("backend:get-config"),
  getSpeechSettings: () => ipcRenderer.invoke("speech:get"),
  saveSpeechSettings: (settings) => ipcRenderer.invoke("speech:save", settings),
  getJarvisSessionId: () => ipcRenderer.invoke("jarvis:get-session-id"),
  setJarvisSessionId: (sessionId) => ipcRenderer.invoke("jarvis:set-session-id", sessionId),
  getResourceStatus: () => ipcRenderer.invoke("assets:get-resource-status"),
  getPathInfo: (targetPath) => ipcRenderer.invoke("path:get-info", targetPath),
  startVoiceServices: (ttsOptions) => ipcRenderer.invoke("voice-services:start", ttsOptions),
  stopVoiceServices: () => ipcRenderer.invoke("voice-services:stop"),
  getVoiceServicesStatus: () => ipcRenderer.invoke("voice-services:get-status"),
  setVoiceSleeping: (sleeping) => ipcRenderer.invoke("voice-services:set-sleeping", sleeping),
  getVoiceLoggingState: () => ipcRenderer.invoke("voice-logging:get-state"),
  setVoiceLoggingEnabled: (enabled) => ipcRenderer.invoke("voice-logging:set-enabled", enabled),
  openVoiceServicesLogFolder: () => ipcRenderer.invoke("voice-services:open-log-folder"),
  onVoiceServicesEvent: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on("voice-services:event", listener);
    return () => ipcRenderer.removeListener("voice-services:event", listener);
  },
  showModelFileDialog: () => ipcRenderer.invoke("llm:show-model-file-dialog"),
  getLlmModelPath: () => ipcRenderer.invoke("llm:get-model-path"),
  setLlmModelPath: (modelPath) => ipcRenderer.invoke("llm:set-model-path", modelPath),
  getLlmConfig: () => ipcRenderer.invoke("llm:get-config"),
  setLlmConfig: (config) => ipcRenderer.invoke("llm:set-config", config),
  getLlmModelInfo: (modelPath) => ipcRenderer.invoke("llm:get-model-info", modelPath),
  scanLoraLocal: () => ipcRenderer.invoke("lora:scan-local"),
  showAudioFileDialog: () => ipcRenderer.invoke("tts:show-audio-file-dialog"),
  getTtsConfig: () => ipcRenderer.invoke("tts:get-config"),
  saveTtsConfig: (config) => ipcRenderer.invoke("tts:save-config", config),
  getAssetsRoot: () => ipcRenderer.invoke("assets:get-root"),
  chooseAssetsRoot: () => ipcRenderer.invoke("assets:choose-root"),
  setAssetsRoot: (assetsRoot) => ipcRenderer.invoke("assets:set-root", assetsRoot),
  clearAssetsRoot: () => ipcRenderer.invoke("assets:clear-root"),
  listJarvisSessions: () => ipcRenderer.invoke("jarvis:list-sessions"),
  modelRequest: input => ipcRenderer.invoke("jarvis:models",input),
  onActivity: callback=>{
    const update=(_,jobs)=>callback(jobs)
    ipcRenderer.on("jarvis:activity",update)
    return ()=>ipcRenderer.removeListener("jarvis:activity",update)
  },
  onNotice: callback=>{
    const notify=(_,data)=>callback(data)
    ipcRenderer.on("jarvis:notice",notify)
    return ()=>ipcRenderer.removeListener("jarvis:notice",notify)
  },
  followKernel: (device,callback)=>{
    const token=crypto.randomUUID();
    const receive=(_,data)=>{if(data.token===token)callback(data.kernel)}
    ipcRenderer.on("qilo:flow-data",receive);
    ipcRenderer.send("qilo:flow",token,device);
    return ()=>{ipcRenderer.removeListener("qilo:flow-data",receive);ipcRenderer.send("qilo:flow",token,null)};
  },
  kernel: (request) => ipcRenderer.invoke("jarvis:kernel", request),
  components: op => ipcRenderer.invoke("qilo:components",op),
  textPrompt: message=>ipcRenderer.send("qilo:text",message),
  onTextEvent: callback=>{
    const relay=(_,data)=>callback(data)
    ipcRenderer.on("qilo:text-event",relay)
    return ()=>ipcRenderer.removeListener("qilo:text-event",relay)
  },
  computerLoad: () => ipcRenderer.invoke("jarvis:computer-load"),
  meshStatus: () => ipcRenderer.invoke("jarvis:mesh-status"),
  phoneOpen: () => ipcRenderer.invoke("jarvis:phone-open"),
  meshOpen: () => ipcRenderer.invoke("jarvis:mesh-open"),
  createJarvisSession: () => ipcRenderer.invoke("jarvis:create-session"),
  renameJarvisSession: (sessionId, name) => ipcRenderer.invoke("jarvis:rename-session", sessionId, name),
  rebaseJarvisSession: (sessionId) => ipcRenderer.invoke("jarvis:rebase-session", sessionId)
});
