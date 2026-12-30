const nativeHost = !process.versions.electron && process.env.QILO_NATIVE==="1" ? require("./native-host.cjs") : null
const { app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog, powerMonitor, screen } = nativeHost || require("electron");
function localView(sender){return nativeHost ? sender===nativeHost.view.webContents : sender.getURL().startsWith("file:")}
const { spawn, spawnSync, execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

// 8011 is upstream Whispera's standalone default. The Jarvis launcher and
// supervisor both use 8111 and pass it through MINIMIND_BACKEND_* explicitly
// (see jarvis/.env.example), so this fallback only applies to a bare checkout.
const BACKEND_HTTP_BASE = process.env.MINIMIND_BACKEND_HTTP_BASE || "http://127.0.0.1:8011";
// Derive the socket URL from the HTTP base when it is not given explicitly, so
// changing one port cannot leave the renderer dialing a stale one.
const BACKEND_WS_URL = process.env.MINIMIND_BACKEND_WS_URL
  || `${BACKEND_HTTP_BASE.replace(/^http/, "ws").replace(/\/+$/, "")}/ws/realtime`;
const LLAMA_HTTP_BASE = process.env.MINIMIND_LLM_BASE_URL || "http://127.0.0.1:8080";
const JARVIS_BRIDGE_URL = process.env.MINIMIND_JARVIS_BRIDGE_URL || "";
const JARVIS_BRIDGE_MODEL = process.env.MINIMIND_JARVIS_BRIDGE_MODEL || "mimo-v2.6-flash";
const JARVIS_WEB_URL = process.env.JARVIS_WEB_URL || "";
const JARVIS_RENDERER = String(process.env.JARVIS_RENDERER || "legacy").trim().toLowerCase();
const JARVIS_REACT_DEV_URL = process.env.JARVIS_REACT_DEV_URL || "";
const disableHardwareGpu = /^(1|true|yes)$/i.test(process.env.JARVIS_DISABLE_GPU || "0");
const MEMORY_ENABLED = !/^(0|false|no)$/i.test(process.env.MINIMIND_MEMORY_ENABLED || "0");
const MEMORY_EMBEDDER_HTTP_BASE = process.env.MINIMIND_MEMORY_EMBEDDER_BASE_URL || "http://127.0.0.1:8081";
const configuredRealtimeLlmTimeoutSeconds = Number(process.env.MINIMIND_LLM_TIMEOUT_SECONDS || "75");
const REALTIME_LLM_TIMEOUT_SECONDS = Number.isFinite(configuredRealtimeLlmTimeoutSeconds)
  ? Math.max(10, configuredRealtimeLlmTimeoutSeconds)
  : 75;
const DEV_REPO_ROOT = path.resolve(__dirname, "..");
const PACKAGED_BUNDLE_ROOT = path.join(process.resourcesPath || __dirname, "app-bundle");
const PACKAGED_APP_ROOT = path.dirname(process.execPath);
const REPO_ROOT = app.isPackaged ? PACKAGED_BUNDLE_ROOT : DEV_REPO_ROOT;
const APP_ROOT = app.isPackaged ? PACKAGED_APP_ROOT : DEV_REPO_ROOT;
const LLM_MODULE_ROOT = path.join(REPO_ROOT, "llm-module");
const DEFAULT_TTS_MODULE_SRC = path.join(REPO_ROOT, "voxcpm-tts-streaming-module", "src");
const DEFAULT_VAD_MODEL_PATH = path.join(REPO_ROOT, "model", "vad", "silero_vad.onnx");
const configuredStartTimeoutMs = Number(process.env.MINIMIND_SERVICE_START_TIMEOUT_MS || 180000);
const DEFAULT_START_TIMEOUT_MS = Number.isFinite(configuredStartTimeoutMs) ? configuredStartTimeoutMs : 180000;
const WINDOW_ICON_PATH = path.join(__dirname, "build", "icon.ico");

// The native voice window is mostly SVG/CSS. On affected Windows drivers,
// Chromium GPU composition can blank the whole Electron surface while the
// backend keeps running. Keep software composition opt-in so the Web debug UI
// can retain its normal GPU path, while the desktop launcher can opt out.
if (disableHardwareGpu && !nativeHost) {
  app.disableHardwareAcceleration();
}

const runtimeRoot=path.resolve(REPO_ROOT,"../jarvis/runtime")
const profileDir=process.env.QILO_TEST_PROFILE||runtimeRoot
const profiles=require("./voice-profile.cjs").profiles(runtimeRoot,profileDir)
function isTextOnlyInstall() {
  return !!JARVIS_BRIDGE_URL && profiles.read().missing.length>0
}

const resident = require("./resident.cjs");
if(!nativeHost)resident.configure(app);
const hasSingleInstanceLock = nativeHost || app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (app.isReady()) {
      showMainWindow();
      // The hidden supervisor may relaunch the shortcut after a managed voice
      // child exits. Electron's single-instance lock keeps this process alive,
      // so explicitly re-run the idempotent service start path here.
      if (!isTextOnlyInstall()) void startVoiceServices().catch((error) => {
        console.error(`second-instance voice recovery failed: ${error.message}`);
        sendServiceEvent("start.error", { message: error.message });
      });
    }
  });
}

const CONFIG_DIR = path.join(app.getPath("userData"), "config");
const CONFIG_FILE = path.join(CONFIG_DIR, "app-config.json");

// Assets live in a single root that can be overridden at runtime. Resolution order:
//   1. MINIMIND_ASSETS_ROOT env var (explicit override, highest priority)
//   2. the folder chosen in Settings and stored in app-config.json (if it still exists)
//   3. the bundled/default "assets" folder next to the app
// Everything below is resolved on demand so a Settings change takes effect without a
// full restart (running services still need a restart to pick up new paths).
function getDefaultAssetsRoot() {
  return path.join(APP_ROOT, "assets");
}

function getAssetsRoot() {
  if (process.env.MINIMIND_ASSETS_ROOT) {
    return process.env.MINIMIND_ASSETS_ROOT;
  }
  const configured = loadAssetsRoot();
  if (configured && pathExists(configured, "directory")) {
    return configured;
  }
  return getDefaultAssetsRoot();
}

// Report where the active assets root came from, so the UI can explain the
// current state ("env" / "config" / "default") without duplicating the logic.
function getAssetsRootSource() {
  if (process.env.MINIMIND_ASSETS_ROOT) {
    return "env";
  }
  const configured = loadAssetsRoot();
  if (configured && pathExists(configured, "directory")) {
    return "config";
  }
  return "default";
}

function getLlamaServerPath() {
  if (process.env.MINIMIND_LLAMA_SERVER) {
    return process.env.MINIMIND_LLAMA_SERVER;
  }
  return path.join(getAssetsRoot(), "llama-bin", process.platform === "win32" ? "llama-server.exe" : "llama-server");
}

function getLlmModelsRoot() {
  return path.join(getAssetsRoot(), "llm");
}

function getMemoryModelsRoot() {
  return path.join(getAssetsRoot(), "embedding");
}

function getAsrModelPath() {
  return process.env.MINIMIND_ASR_MODEL_PATH || path.join(getAssetsRoot(), "asr", "SenseVoiceSmall");
}

function getTtsModelPathCandidates() {
  const assetsRoot = getAssetsRoot();
  return [
    path.join(assetsRoot, "tts", "openbmb__VoxCPM2"),
    path.join(assetsRoot, "tts", "openbmb__VoxCPM1.5")
  ];
}

function getDefaultTtsModelPath() {
  const candidates = getTtsModelPathCandidates();
  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

function getLoraRoot() {
  return process.env.MINIMIND_TTS_LORA_ROOT || path.join(getAssetsRoot(), "lora");
}

const DEFAULT_LLM_CONFIG = {
  mode: "local",              // "local" = bundled llama-server + GGUF, "api" = external OpenAI-compatible endpoint
  modelPath: null,            // local mode: path to a .gguf file
  api: {
    baseUrl: "",              // e.g. https://api.openai.com or https://api.openai.com/v1 (/v1 auto-handled downstream)
    apiKey: "",               // stored in plaintext in app-config.json (local desktop app)
    model: ""                 // model name, entered manually by the user
  }
};

const DEFAULT_TTS_CONFIG = {
  model_version: "1.5",
  lora_selection: null,
  prompt_audio_path: null,
  prompt_text: null,
  cfg_value: 2.0,
  inference_timesteps: 10,
  seed: -1
};

function ensureConfigDir() {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

function loadConfig() {
  try {
    ensureConfigDir();
    if (fs.existsSync(CONFIG_FILE)) {
      const data = fs.readFileSync(CONFIG_FILE, "utf8");
      return JSON.parse(data);
    }
  } catch (error) {
    console.error("Failed to load config:", error);
  }
  return { llm: { ...DEFAULT_LLM_CONFIG }, tts: { ...DEFAULT_TTS_CONFIG } };
}

function saveConfig(config) {
  try {
    ensureConfigDir();
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(config, null, 2), "utf8");
    return true;
  } catch (error) {
    console.error("Failed to save config:", error);
    return false;
  }
}

function loadLlmConfig() {
  const config = loadConfig();
  const stored = config.llm || {};
  // Merge over defaults so older configs (which only had modelPath) gain the
  // new mode/api fields without losing the previously selected GGUF path.
  return {
    ...DEFAULT_LLM_CONFIG,
    ...stored,
    mode: stored.mode === "api" ? "api" : "local",
    api: { ...DEFAULT_LLM_CONFIG.api, ...(stored.api || {}) }
  };
}

function saveLlmConfig(llmConfig) {
  const config = loadConfig();
  config.llm = llmConfig;
  return saveConfig(config);
}

function loadTtsConfig() {
  const config = loadConfig();
  return config.tts || { ...DEFAULT_TTS_CONFIG };
}

function saveTtsConfig(ttsConfig) {
  const config = loadConfig();
  config.tts = ttsConfig;
  return saveConfig(config);
}

function loadAssetsRoot() {
  const config = loadConfig();
  const stored = config.assetsRoot;
  return typeof stored === "string" && stored.trim() ? stored.trim() : null;
}

function saveAssetsRoot(assetsRoot) {
  const config = loadConfig();
  if (assetsRoot && String(assetsRoot).trim()) {
    config.assetsRoot = String(assetsRoot).trim();
  } else {
    delete config.assetsRoot;
  }
  return saveConfig(config);
}

function pathExists(targetPath, kind = "any") {
  try {
    const stats = fs.statSync(targetPath);
    if (kind === "file") {
      return stats.isFile();
    }
    if (kind === "directory") {
      return stats.isDirectory();
    }
    return true;
  } catch (_) {
    return false;
  }
}

function listGgufModels(rootDir) {
  if (!pathExists(rootDir, "directory")) {
    return [];
  }

  const matches = [];
  const stack = [rootDir];

  while (stack.length) {
    const currentDir = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch (_) {
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }
      if (entry.isFile() && entry.name.toLowerCase().endsWith(".gguf")) {
        matches.push(fullPath);
      }
    }
  }

  return matches.sort((a, b) => a.localeCompare(b));
}

function resolveLlmModelSelection() {
  const config = loadLlmConfig();
  const configuredPath = config.modelPath || null;
  const envPath = process.env.MINIMIND_LLM_MODEL || null;
  const ggufCandidates = listGgufModels(getLlmModelsRoot());

  if (configuredPath && pathExists(configuredPath, "file")) {
    return {
      configuredPath,
      resolvedPath: configuredPath,
      source: "config",
      candidates: ggufCandidates
    };
  }

  if (envPath && pathExists(envPath, "file")) {
    return {
      configuredPath,
      resolvedPath: envPath,
      source: "env",
      candidates: ggufCandidates
    };
  }

  if (ggufCandidates.length === 1) {
    return {
      configuredPath,
      resolvedPath: ggufCandidates[0],
      source: "assets.auto",
      candidates: ggufCandidates
    };
  }

  return {
    configuredPath,
    resolvedPath: null,
    source: ggufCandidates.length > 1 ? "assets.multiple" : "missing",
    candidates: ggufCandidates
  };
}

function resolveMemoryModelSelection() {
  const envPath = process.env.MINIMIND_MEMORY_EMBEDDER_MODEL_PATH || null;
  const ggufCandidates = listGgufModels(getMemoryModelsRoot());

  if (envPath && pathExists(envPath, "file")) {
    return {
      resolvedPath: envPath,
      source: "env",
      candidates: ggufCandidates
    };
  }

  if (ggufCandidates.length === 1) {
    return {
      resolvedPath: ggufCandidates[0],
      source: "assets.auto",
      candidates: ggufCandidates
    };
  }

  return {
    resolvedPath: null,
    source: ggufCandidates.length > 1 ? "assets.multiple" : "missing",
    candidates: ggufCandidates
  };
}

function getResourceStatus() {
  const llmSelection = resolveLlmModelSelection();
  const memorySelection = resolveMemoryModelSelection();
  const llamaServerPath = process.env.MINIMIND_LLAMA_SERVER || getLlamaServerPath();
  const asrModelPath = process.env.MINIMIND_ASR_MODEL_PATH || getAsrModelPath();
  const vadModelPath = process.env.MINIMIND_VAD_MODEL_PATH || DEFAULT_VAD_MODEL_PATH;
  const ttsModelPath = process.env.MINIMIND_TTS_MODEL_PATH || getDefaultTtsModelPath();
  const assetsRoot = getAssetsRoot();

  return {
    appRoot: APP_ROOT,
    assetsRoot,
    assetsRootSource: getAssetsRootSource(),
    assetsRootExists: pathExists(assetsRoot, "directory"),
    llama: {
      path: llamaServerPath,
      exists: pathExists(llamaServerPath, "file")
    },
    llm: {
      directory: getLlmModelsRoot(),
      configuredPath: llmSelection.configuredPath,
      resolvedPath: llmSelection.resolvedPath,
      exists: Boolean(llmSelection.resolvedPath && pathExists(llmSelection.resolvedPath, "file")),
      source: llmSelection.source,
      candidateCount: llmSelection.candidates.length
    },
    memory: {
      enabled: MEMORY_ENABLED,
      directory: getMemoryModelsRoot(),
      embedderHttpBase: MEMORY_EMBEDDER_HTTP_BASE,
      resolvedPath: memorySelection.resolvedPath,
      exists: !MEMORY_ENABLED || Boolean(memorySelection.resolvedPath && pathExists(memorySelection.resolvedPath, "file")),
      source: memorySelection.source,
      candidateCount: memorySelection.candidates.length
    },
    asr: {
      path: asrModelPath,
      exists: pathExists(asrModelPath, "directory")
    },
    vad: {
      path: vadModelPath,
      exists: pathExists(vadModelPath, "file")
    },
    tts: {
      path: ttsModelPath,
      exists: pathExists(ttsModelPath, "directory")
    },
    lora: {
      path: getLoraRoot(),
      exists: pathExists(getLoraRoot(), "directory")
    },
    summary: {
      llmReady: pathExists(llamaServerPath, "file") && Boolean(llmSelection.resolvedPath && pathExists(llmSelection.resolvedPath, "file")),
      memoryReady: !MEMORY_ENABLED || Boolean(memorySelection.resolvedPath && pathExists(memorySelection.resolvedPath, "file")),
      asrReady: pathExists(asrModelPath, "directory"),
      vadReady: pathExists(vadModelPath, "file"),
      ttsReady: pathExists(ttsModelPath, "directory")
    }
  };
}

function getPathInfo(targetPath) {
  if (!targetPath) {
    return {
      exists: false,
      type: null,
      path: null,
    };
  }

  try {
    const resolvedPath = path.resolve(String(targetPath));
    const stats = fs.statSync(resolvedPath);
    return {
      exists: true,
      type: stats.isDirectory() ? "directory" : stats.isFile() ? "file" : "other",
      path: resolvedPath,
      sizeBytes: stats.size,
    };
  } catch (error) {
    return {
      exists: false,
      type: null,
      path: path.resolve(String(targetPath)),
      error: error.message,
    };
  }
}

function scanLoraDirectory() {
  const loraRoot = path.resolve(getLoraRoot());
  if (!fs.existsSync(loraRoot)) {
    return [];
  }

  const checkpoints = [];

  function scanDir(dir, relativePath = "") {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        const fullPath = path.join(dir, entry.name);
        const relPath = relativePath ? `${relativePath}/${entry.name}` : entry.name;

        const hasSafetensors = fs.existsSync(path.join(fullPath, "lora_weights.safetensors"));
        const hasCkpt = fs.existsSync(path.join(fullPath, "lora_weights.ckpt"));

        if (hasSafetensors || hasCkpt) {
          let baseModel = null;
          const configPath = path.join(fullPath, "lora_config.json");
          if (fs.existsSync(configPath)) {
            try {
              const configData = JSON.parse(fs.readFileSync(configPath, "utf8"));
              baseModel = configData.base_model || null;
            } catch (e) {
              // Ignore config read errors
            }
          }
          checkpoints.push({
            path: relPath,
            label: relPath,
            base_model: baseModel
          });
        }

        scanDir(fullPath, relPath);
      }
    } catch (e) {
      // Ignore directory read errors
    }
  }

  scanDir(loraRoot);
  return checkpoints.sort((a, b) => (b.path || "").localeCompare(a.path || ""));
}

let mainWindow = null;
let tray = null;
let quitRequested = false;
let serviceStartPromise = null;
let serviceStopPromise = null;
let rendererRecoveryTimer = null;
let rendererRecoveryWindowStartedAt = 0;
let rendererRecoveryAttempts = 0;

const managedServices = {
  llama: null,
  memory: null,
  realtime: null
};
const serviceLogFiles = {
  llama: null,
  memory: null,
  realtime: null
};
const serviceLogStreams = {
  llama: null,
  memory: null,
  realtime: null
};
const serviceLaunchInfo = {
  llama: null,
  memory: null,
  realtime: null
};
const serviceExits = {
  llama: null,
  memory: null,
  realtime: null
};
const serviceLogs = {
  llama: [],
  memory: [],
  realtime: []
};
let runtimeLoggingEnabled = false;

function parseHttpEndpoint(url, fallbackHost, fallbackPort) {
  try {
    const parsed = new URL(url);
    return {
      host: parsed.hostname || fallbackHost,
      port: Number(parsed.port || fallbackPort),
      origin: parsed.origin
    };
  } catch (_) {
    return { host: fallbackHost, port: fallbackPort, origin: `http://${fallbackHost}:${fallbackPort}` };
  }
}

const llamaEndpoint = parseHttpEndpoint(LLAMA_HTTP_BASE, "127.0.0.1", 8080);
const memoryEndpoint = parseHttpEndpoint(MEMORY_EMBEDDER_HTTP_BASE, "127.0.0.1", 8081);
const backendEndpoint = parseHttpEndpoint(BACKEND_HTTP_BASE, "127.0.0.1", 8011);

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getServiceLogDir() {
  const logDir = path.join(app.getPath("userData"), "service-logs");
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }
  return logDir;
}

function getElectronDiagnosticLogPath() {
  return path.join(getServiceLogDir(), "electron-diagnostics.log");
}

function writeElectronDiagnostic(type, payload = {}) {
  try {
    const entry = {
      at: new Date().toISOString(),
      type,
      ...payload
    };
    fs.appendFileSync(getElectronDiagnosticLogPath(), `${JSON.stringify(entry)}\n`, "utf8");
  } catch (_) {
    // Diagnostics must never interfere with the voice host.
  }
}

function scheduleRendererRecovery(reason) {
  if (quitRequested || !mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  const now = Date.now();
  if (!rendererRecoveryWindowStartedAt || now - rendererRecoveryWindowStartedAt > 60_000) {
    rendererRecoveryWindowStartedAt = now;
    rendererRecoveryAttempts = 0;
  }
  if (rendererRecoveryAttempts >= 2) {
    writeElectronDiagnostic("renderer.recovery_skipped", { reason, attempts: rendererRecoveryAttempts });
    return;
  }

  rendererRecoveryAttempts += 1;
  if (rendererRecoveryTimer) {
    clearTimeout(rendererRecoveryTimer);
  }
  writeElectronDiagnostic("renderer.recovery_scheduled", {
    reason,
    attempt: rendererRecoveryAttempts
  });
  rendererRecoveryTimer = setTimeout(() => {
    rendererRecoveryTimer = null;
    if (!quitRequested && mainWindow && !mainWindow.isDestroyed()) {
      writeElectronDiagnostic("renderer.recovery_reload", { reason });
      mainWindow.reload();
    }
  }, 600);
}

app.on("child-process-gone", (_event, details = {}) => {
  const type = String(details.type || "").toLowerCase();
  writeElectronDiagnostic("child_process.gone", {
    type: details.type || null,
    reason: details.reason || null,
    exitCode: details.exitCode ?? null,
    serviceName: details.serviceName || null
  });
  if (type === "renderer" && details.reason && details.reason !== "clean-exit") {
    scheduleRendererRecovery(`child-process:${details.reason}`);
  }
  if (type === "gpu" && details.reason && details.reason !== "clean-exit") {
    scheduleRendererRecovery(`gpu:${details.reason}`);
  }
});

function getTurnCaptureDir() {
  const captureDir = path.join(getServiceLogDir(), "session-captures");
  if (!fs.existsSync(captureDir)) {
    fs.mkdirSync(captureDir, { recursive: true });
  }
  return captureDir;
}

function makeLogTimestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function closeServiceLog(name) {
  if (serviceLogStreams[name]) {
    serviceLogStreams[name].end();
    serviceLogStreams[name] = null;
  }
}

function openServiceLog(name, command, args, cwd) {
  closeServiceLog(name);
  const logFile = path.join(getServiceLogDir(), `${makeLogTimestamp()}-${name}.log`);
  const stream = fs.createWriteStream(logFile, { flags: "a", encoding: "utf8" });
  serviceLogFiles[name] = logFile;
  serviceLogStreams[name] = stream;
  stream.write(`[${new Date().toISOString()}] ${name} start\n`);
  stream.write(`cwd: ${cwd}\n`);
  stream.write(`command: ${command} ${args.join(" ")}\n\n`);
  return logFile;
}

function ensureServiceLog(name) {
  if (!runtimeLoggingEnabled) {
    return null;
  }
  if (serviceLogStreams[name]) {
    return serviceLogFiles[name];
  }
  const launchInfo = serviceLaunchInfo[name];
  if (!launchInfo) {
    return null;
  }
  return openServiceLog(name, launchInfo.command, launchInfo.args, launchInfo.cwd);
}

function writeServiceLog(name, level, text) {
  if (!runtimeLoggingEnabled || !text) {
    return;
  }
  ensureServiceLog(name);
  const stream = serviceLogStreams[name];
  if (!stream) {
    return;
  }
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (line) {
      stream.write(`[${new Date().toISOString()}] [${level}] ${line}\n`);
    }
  }
}

function sendServiceEvent(type, payload = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  mainWindow.webContents.send("voice-services:event", {
    type,
    at: new Date().toISOString(),
    ...payload
  });
}

function getVoiceLoggingState() {
  return {
    enabled: runtimeLoggingEnabled,
    logsDir: getServiceLogDir(),
    turnCaptureDir: getTurnCaptureDir(),
  };
}

function setVoiceLoggingEnabled(enabled) {
  runtimeLoggingEnabled = Boolean(enabled);
  if (!runtimeLoggingEnabled) {
    closeServiceLog("llama");
    closeServiceLog("memory");
    closeServiceLog("realtime");
  } else {
    if (isChildRunning(managedServices.llama)) {
      ensureServiceLog("llama");
    }
    if (isChildRunning(managedServices.memory)) {
      ensureServiceLog("memory");
    }
    if (isChildRunning(managedServices.realtime)) {
      ensureServiceLog("realtime");
    }
  }
  sendServiceEvent("logging.capture_changed", getVoiceLoggingState());
  return getVoiceLoggingState();
}

function resolvePythonExecutable() {
  const installed=path.join(runtimeRoot,"pipecat-env/Scripts/python.exe")
  if(JARVIS_BRIDGE_URL&&fs.existsSync(installed))return installed
  if (process.env.MINIMIND_PYTHON) {
    return process.env.MINIMIND_PYTHON;
  }

  const bundledPython = process.platform === "win32"
    ? path.join(REPO_ROOT, "runtime", "python", "python.exe")
    : path.join(REPO_ROOT, "runtime", "python", "bin", "python3");
  if (fs.existsSync(bundledPython)) {
    return bundledPython;
  }

  if (process.env.CONDA_PREFIX) {
    const condaPython = path.join(process.env.CONDA_PREFIX, process.platform === "win32" ? "python.exe" : "bin/python");
    if (fs.existsSync(condaPython)) {
      return condaPython;
    }
  }

  return process.env.PYTHON || "python";
}

function checkMem0RuntimeReady(pythonExecutable) {
  if (!MEMORY_ENABLED) {
    return;
  }

  const result = spawnSync(
    pythonExecutable,
    [
      "-X",
      "utf8",
      "-c",
      "from mem0 import Memory; import openai, posthog, qdrant_client, sqlalchemy; print(Memory.__name__)"
    ],
    {
      cwd: REPO_ROOT,
      env: {
        ...process.env,
        PYTHONUTF8: "1",
        PYTHONIOENCODING: "utf-8",
      },
      windowsHide: true,
      encoding: "utf8",
    }
  );

  if (result.error) {
    throw new Error(`Memory dependency check failed for ${pythonExecutable}: ${result.error.message}`);
  }

  if (result.status !== 0) {
    const detail = String(result.stderr || result.stdout || `exit code ${result.status}`).trim();
    throw new Error(
      `Memory is enabled but mem0 dependencies are unavailable in ${pythonExecutable}. ` +
      `Run: ${pythonExecutable} -m pip install -r requirements-mem0.txt. ` +
      `Details: ${detail.slice(-500)}`
    );
  }
}

function isChildRunning(child) {
  return Boolean(child && child.exitCode === null && !child.killed);
}

function attachProcessEvents(name, child) {
  const pipeLog = (stream, level) => {
    stream.on("data", (chunk) => {
      const rawText = chunk.toString("utf8");
      writeServiceLog(name, level, rawText);
      const text = rawText.trim();
      if (text) {
        serviceLogs[name].push(`[${level}] ${text}`);
        serviceLogs[name] = serviceLogs[name].slice(-30);
        if (runtimeLoggingEnabled) {
          sendServiceEvent("process.output", {
            service: name,
            level,
            text: text.slice(-4000),
            logFile: serviceLogFiles[name]
          });
        }
      }
    });
  };

  pipeLog(child.stdout, "stdout");
  pipeLog(child.stderr, "stderr");

  child.on("exit", (code, signal) => {
    serviceExits[name] = {
      code,
      signal,
      logs: [...serviceLogs[name]]
    };
    sendServiceEvent("process.exit", { service: name, code, signal });
    closeServiceLog(name);
    if (managedServices[name] === child) {
      managedServices[name] = null;
    }
  });

  child.on("error", (error) => {
    serviceExits[name] = {
      code: null,
      signal: null,
      error: error.message,
      logs: [...serviceLogs[name]]
    };
    sendServiceEvent("process.error", { service: name, message: error.message });
    closeServiceLog(name);
  });
}

async function fetchJson(url, timeoutMs = 3000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      return { ok: false, status: response.status, data: null };
    }
    return { ok: true, status: response.status, data: await response.json() };
  } catch (error) {
    return { ok: false, status: 0, data: null, error: error.message };
  } finally {
    clearTimeout(timeout);
  }
}

async function postJson(url, payload, timeoutMs = DEFAULT_START_TIMEOUT_MS) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload ?? {}),
      signal: controller.signal
    });
    let data = null;
    try {
      data = await response.json();
    } catch (_) {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  } catch (error) {
    return { ok: false, status: 0, data: null, error: error.message };
  } finally {
    clearTimeout(timeout);
  }
}

async function checkLlamaReady() {
  const result = await fetchJson(`${llamaEndpoint.origin}/v1/models`);
  return result.ok ? result : null;
}

async function checkMemoryReady() {
  if (!MEMORY_ENABLED) {
    return { ok: true, status: 200, data: { disabled: true } };
  }
  const result = await fetchJson(`${memoryEndpoint.origin}/v1/models`);
  return result.ok ? result : null;
}

async function checkRealtimeReady(expectedTimeoutSeconds = null) {
  // Windows can spend seconds retransmitting on an unopened loopback port.
  // Only bound the connect phase. Once connected keep the normal HTTP budget.
  if(nativeHost && backendEndpoint.hostname==="127.0.0.1"){
    const listening=await new Promise(resolve=>{
      const s=require("node:net").connect(Number(backendEndpoint.port),"127.0.0.1")
      const finish=ok=>{s.destroy();resolve(ok)}
      s.setTimeout(120,()=>finish(false))
      s.once("error",()=>finish(false))
      s.once("connect",()=>finish(true))
    })
    if(!listening)return null
  }
  const result = await fetchJson(`${backendEndpoint.origin}/health`);
  if (!result.ok) {
    return null;
  }
  if (result.data && result.data.upstream_ok === false) {
    return null;
  }
  if (
    expectedTimeoutSeconds !== null
    && (!Number.isFinite(Number(result.data?.llm_timeout_seconds))
      || Math.abs(Number(result.data.llm_timeout_seconds) - expectedTimeoutSeconds) > 0.1)
  ) {
    return null;
  }
  return result;
}

async function warmupRealtimeModels(ttsOptions = null) {
  sendServiceEvent("warmup.begin", { service: "realtime", stage: "models", url: `${backendEndpoint.origin}/warmup` });
  const result = await postJson(`${backendEndpoint.origin}/warmup`, {
    force: false,
    background_voice: Boolean(nativeHost),
    tts_options: ttsOptions || undefined,
  });
  if (!result.ok || !result.data || result.data.ok === false) {
    const detail = result.data && (result.data.detail || result.data.error);
    const errorMessage = detail || result.error || `warmup failed with status ${result.status}`;
    sendServiceEvent("warmup.error", { service: "realtime", stage: "models", message: errorMessage });
    throw new Error(errorMessage);
  }
  sendServiceEvent("warmup.completed", {
    service: "realtime",
    stage: "models",
    cached: Boolean(result.data.cached),
    asr_model_load_ms: result.data.asr_model_load_ms,
    asr_inference_ms: result.data.asr_inference_ms,
    tts_model_load_ms: result.data.tts_model_load_ms,
    tts_inference_ms: result.data.tts_inference_ms,
    total_ms: result.data.total_ms,
  });
  return result.data;
}

function formatRecentServiceLogs(name) {
  const logs = serviceLogs[name] || [];
  if (!logs.length) {
    return "";
  }
  return ` Recent ${name} logs: ${logs.slice(-8).join(" | ")}`;
}

async function waitForReady(service, name, checkReady, childGetter, timeoutMs = DEFAULT_START_TIMEOUT_MS) {
  const startedAt = Date.now();
  let lastError = null;

  while (Date.now() - startedAt < timeoutMs) {
    const exit = serviceExits[name];
    if (exit) {
      const exitDetail = exit.error || `code ${exit.code}${exit.signal ? `, signal ${exit.signal}` : ""}`;
      throw new Error(`${service} exited early with ${exitDetail}.${formatRecentServiceLogs(name)}`);
    }

    const child = childGetter();
    if (child && child.exitCode !== null) {
      throw new Error(`${service} exited early with code ${child.exitCode}.${formatRecentServiceLogs(name)}`);
    }

    const result = await checkReady();
    if (result) {
      return result;
    }

    lastError = `${service} is not ready yet`;
    await delay(nativeHost && name==="realtime" && Date.now()-startedAt<10000 ? 100 : 1000);
  }

  throw new Error(`${lastError || service} after ${Math.round(timeoutMs / 1000)}s`);
}

function spawnManagedService(name, command, args, cwd, extraEnv = null) {
  serviceExits[name] = null;
  serviceLogs[name] = [];
  serviceLaunchInfo[name] = { command, args: [...args], cwd };
  const logFile = runtimeLoggingEnabled ? openServiceLog(name, command, args, cwd) : null;
  sendServiceEvent("process.start", { service: name, command, args, cwd, logFile });
  const childEnv = {
    ...process.env,
    // Avoid a full BLAS worker pool alongside the realtime ONNX sessions.
    ...(name === "realtime" ? { OPENBLAS_NUM_THREADS: "1", MKL_NUM_THREADS: "1", PYTHONDONTWRITEBYTECODE: "1" } : {}),
    PYTHONUTF8: "1",
    PYTHONIOENCODING: "utf-8",
    ...(extraEnv || {}),
  };
  const child = spawn(command, args, {
    cwd,
    env: childEnv,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"]
  });
  managedServices[name] = child;
  attachProcessEvents(name, child);
  return child;
}

function buildPythonInvocation(pythonExecutable, moduleArgs) {
  return {
    command: pythonExecutable,
    args: ["-X", "utf8", ...moduleArgs],
  };
}

function buildLlamaArgs(pythonExecutable) {
  const args = ["scripts/start_llama_server.py", "--host", llamaEndpoint.host, "--port", String(llamaEndpoint.port)];
  const llamaServerPath = getLlamaServerPath();
  if (!pathExists(llamaServerPath, "file")) {
    throw new Error(`llama-server executable not found: ${llamaServerPath}`);
  }
  args.push("--server", llamaServerPath);

  const llmSelection = resolveLlmModelSelection();
  const modelPath = llmSelection.resolvedPath;
  if (modelPath) {
    args.push("--model", modelPath);
  } else {
    throw new Error(`No GGUF model is available. Put one in ${getLlmModelsRoot()} or choose a local GGUF file in Settings.`);
  }

  const memoryInferEnabled = !/^(0|false|no)$/i.test(process.env.MINIMIND_MEMORY_INFER || "1");
  const defaultLlamaCtxSize = MEMORY_ENABLED && memoryInferEnabled ? "16384" : "8192";
  args.push("--ctx-size", process.env.MINIMIND_LLAMA_CTX_SIZE || defaultLlamaCtxSize);
  args.push("--n-gpu-layers", process.env.MINIMIND_LLAMA_N_GPU_LAYERS || "99");

  return buildPythonInvocation(pythonExecutable, args);
}

function buildMemoryEmbeddingArgs(pythonExecutable) {
  const args = ["scripts/start_llama_server.py", "--host", memoryEndpoint.host, "--port", String(memoryEndpoint.port)];
  const llamaServerPath = getLlamaServerPath();
  if (!pathExists(llamaServerPath, "file")) {
    throw new Error(`llama-server executable not found: ${llamaServerPath}`);
  }
  args.push("--server", llamaServerPath);

  const memorySelection = resolveMemoryModelSelection();
  const modelPath = memorySelection.resolvedPath;
  if (modelPath) {
    args.push("--model", modelPath);
  } else {
    throw new Error(`Memory is enabled but no embedding GGUF model is available. Set MINIMIND_MEMORY_EMBEDDER_MODEL_PATH or put one GGUF in ${getMemoryModelsRoot()}.`);
  }

  args.push("--ctx-size", process.env.MINIMIND_MEMORY_CTX_SIZE || "512");
  args.push("--n-gpu-layers", process.env.MINIMIND_MEMORY_N_GPU_LAYERS || "99");
  args.push("--extra", "--embedding", "--pooling", process.env.MINIMIND_MEMORY_POOLING || "mean");

  return buildPythonInvocation(pythonExecutable, args);
}

// Decide what LLM endpoint the realtime backend should talk to. In "local"
// mode it uses the bundled llama-server origin; in "api" mode it uses the
// user-entered base URL / model, and returns the api key so the caller can
// inject it into the child process env (never a CLI arg — keeps it out of logs).
function resolveRealtimeLlmOptions() {
  if (JARVIS_BRIDGE_URL) {
    return {
      mode: "api",
      baseUrl: JARVIS_BRIDGE_URL.replace(/\/+$/, ""),
      model: JARVIS_BRIDGE_MODEL,
      apiKey: ""
    };
  }
  const llmConfig = loadLlmConfig();
  if (llmConfig.mode === "api") {
    const baseUrl = String(llmConfig.api.baseUrl || "").trim();
    const model = String(llmConfig.api.model || "").trim();
    const apiKey = String(llmConfig.api.apiKey || "").trim();
    if (!baseUrl) {
      throw new Error("API 模式已启用，但未填写请求地址。请在 LLM 设置中填写并应用配置。");
    }
    if (!model) {
      throw new Error("API 模式已启用，但未填写模型名。请在 LLM 设置中填写并应用配置。");
    }
    return { mode: "api", baseUrl: baseUrl.replace(/\/+$/, ""), model, apiKey };
  }
  return { mode: "local", baseUrl: llamaEndpoint.origin, model: null, apiKey: "" };
}

function buildRealtimeArgs(pythonExecutable, llmOptions) {
  const asrMode = process.env.MINIMIND_ASR_MODE || "local";
  const asrModelPath = getAsrModelPath();
  if (asrMode !== "cloud" && !pathExists(asrModelPath, "directory")) {
    throw new Error(`ASR model directory not found: ${asrModelPath}`);
  }
  const vadModelPath = process.env.MINIMIND_VAD_MODEL_PATH || DEFAULT_VAD_MODEL_PATH;
  if (!pathExists(vadModelPath, "file")) {
    throw new Error(`VAD model file not found: ${vadModelPath}`);
  }

  const args = [
    "-m",
    "realtime.app",
    "--host",
    backendEndpoint.host,
    "--port",
    String(backendEndpoint.port),
    "--asr-mode",
    asrMode,
    "--asr-model-path",
    asrModelPath,
    "--asr-device",
    process.env.MINIMIND_ASR_DEVICE || "cuda",
    "--llm-timeout-seconds",
    String(REALTIME_LLM_TIMEOUT_SECONDS),
    "--vad-path",
    vadModelPath,
    "--llm-base-url",
    llmOptions.baseUrl
  ];
  if (llmOptions.model) {
    args.push("--llm-model", llmOptions.model);
  }

  const ttsMode = process.env.MINIMIND_TTS_MODE || "local";
  const disableTts = /^(1|true|yes)$/i.test(process.env.MINIMIND_DISABLE_TTS || "");
  const requestedTtsModelPath = process.env.MINIMIND_TTS_MODEL_PATH || getDefaultTtsModelPath();
  const hasBundledTtsStack = fs.existsSync(DEFAULT_TTS_MODULE_SRC) && fs.existsSync(requestedTtsModelPath);
  const enableTts = ttsMode === "cloud" || /^(1|true|yes)$/i.test(process.env.MINIMIND_ENABLE_TTS || "") || hasBundledTtsStack;

  if (disableTts || !enableTts) {
    args.push("--disable-tts");
  } else {
    args.push("--enable-tts");
    args.push("--tts-mode", ttsMode);
    if (requestedTtsModelPath && pathExists(requestedTtsModelPath, "directory")) {
      args.push("--tts-model-path", requestedTtsModelPath);
    }
    const loraRoot = getLoraRoot();
    if (pathExists(loraRoot, "directory")) {
      args.push("--tts-lora-root", loraRoot);
    }
  }
  args.push("--debug-output-dir", getTurnCaptureDir());
  if (/^(1|true|yes)$/i.test(process.env.MINIMIND_DEBUG_TURNS || "")) {
    args.push("--debug-turns");
  }
  if (process.env.MINIMIND_DEBUG_OUTPUT_DIR) {
    args.push("--debug-output-dir", process.env.MINIMIND_DEBUG_OUTPUT_DIR);
  }
  if (MEMORY_ENABLED) {
    args.push("--enable-memory");
  }

  const invocation = buildPythonInvocation(pythonExecutable, args);
  // API key travels via env, not argv, so it never appears in launch logs.
  invocation.env = llmOptions.apiKey ? { MINIMIND_LLM_API_KEY: llmOptions.apiKey } : {};
  if(JARVIS_BRIDGE_URL){
    const {profile,missing}=profiles.read()
    if(missing.length)throw Error("请先配置"+missing.join("、"))
    Object.assign(invocation.env,{QILO_VOICE_MODE:profile,JARVIS_VOICE_PROFILE:"streaming",
      JARVIS_STREAMING_TTS:"melo",JARVIS_TURN_CONTROLLER:profile==="cloud"?"0":"1"})
    if(profile==="local")invocation.env.JARVIS_ALLOW_CLOUD_TTS="0"
  }
  return invocation;
}

async function startVoiceServices(ttsOptions = null) {
  if(isTextOnlyInstall())throw Error("请先在模型与语音设置中完成配置")
  if (serviceStartPromise) {
    return serviceStartPromise;
  }

  if(nativeHost && ttsOptions && isChildRunning(managedServices.realtime) && ttsOptions.preloadOnly) return getVoiceServicesStatus();
  serviceStartPromise = (async () => {
    try {
      const pythonExecutable = resolvePythonExecutable();
      checkMem0RuntimeReady(pythonExecutable);
      sendServiceEvent("start.begin", { python: pythonExecutable });

      const llmOptions = resolveRealtimeLlmOptions();

      if (llmOptions.mode === "api") {
        // API mode: the realtime backend talks directly to an external
        // OpenAI-compatible endpoint, so no local llama-server is started.
        sendServiceEvent("service.ready", { service: "llama", mode: "api", url: llmOptions.baseUrl });
      } else {
        let llamaReady = await checkLlamaReady();
        if (llamaReady) {
          sendServiceEvent("service.ready", { service: "llama", mode: "external", url: llamaEndpoint.origin });
        } else {
          if (!isChildRunning(managedServices.llama)) {
            const { command, args } = buildLlamaArgs(pythonExecutable);
            spawnManagedService("llama", command, args, LLM_MODULE_ROOT);
          }
          llamaReady = await waitForReady("llama-server", "llama", checkLlamaReady, () => managedServices.llama);
          sendServiceEvent("service.ready", { service: "llama", mode: "managed", url: llamaEndpoint.origin });
        }
      }

      if (MEMORY_ENABLED) {
        let memoryReady = await checkMemoryReady();
        if (memoryReady) {
          sendServiceEvent("service.ready", { service: "memory", mode: "external", url: memoryEndpoint.origin });
        } else {
          if (!isChildRunning(managedServices.memory)) {
            const { command, args } = buildMemoryEmbeddingArgs(pythonExecutable);
            spawnManagedService("memory", command, args, LLM_MODULE_ROOT);
          }
          memoryReady = await waitForReady("memory embedding server", "memory", checkMemoryReady, () => managedServices.memory);
          sendServiceEvent("service.ready", { service: "memory", mode: "managed", url: memoryEndpoint.origin });
        }
      }

      let realtimeReady = await checkRealtimeReady(REALTIME_LLM_TIMEOUT_SECONDS);
      if(realtimeReady && JARVIS_BRIDGE_URL && realtimeReady.data?.profile!==profiles.read().profile)
        throw Error("当前语音服务使用其他模式，请退出旧服务后再试")
      if (realtimeReady) {
        sendServiceEvent("service.ready", { service: "realtime", mode: "external", url: backendEndpoint.origin });
      } else {
        if (isChildRunning(managedServices.realtime)) {
          serviceExits.realtime = null;
          await killProcessTree("realtime", managedServices.realtime);
          managedServices.realtime = null;
          serviceExits.realtime = null;
        }
        if (!isChildRunning(managedServices.realtime)) {
          const { command, args, env } = buildRealtimeArgs(pythonExecutable, llmOptions);
          spawnManagedService("realtime", command, args, REPO_ROOT, env);
        }
        realtimeReady = await waitForReady(
          "realtime backend",
          "realtime",
          () => checkRealtimeReady(REALTIME_LLM_TIMEOUT_SECONDS),
          () => managedServices.realtime,
        );
        sendServiceEvent("service.ready", { service: "realtime", mode: "managed", url: backendEndpoint.origin });
      }

      await warmupRealtimeModels(ttsOptions);

      const status = getVoiceServicesStatus();
      sendServiceEvent("start.completed", status);
      return status;
    } catch (error) {
      sendServiceEvent("start.error", { message: error.message });
      await stopVoiceServices().catch((stopError) => sendServiceEvent("stop.error", { message: stopError.message }));
      throw error;
    }
  })();

  try {
    return await serviceStartPromise;
  } finally {
    serviceStartPromise = null;
  }
}

function waitForChildExit(child, timeoutMs = 10000) {
  if (!child || child.exitCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function killProcessTree(name, child) {
  if (!isChildRunning(child)) {
    return;
  }

  sendServiceEvent("process.stop", { service: name, pid: child.pid });
  if (process.platform === "win32") {
    const killer = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
      windowsHide: true,
      stdio: "ignore"
    });
    await new Promise((resolve) => killer.once("exit", resolve));
  } else {
    child.kill("SIGTERM");
  }

  await waitForChildExit(child);
  closeServiceLog(name);
}

async function stopVoiceServices() {
  if (serviceStopPromise) {
    return serviceStopPromise;
  }

  serviceStopPromise = (async () => {
    sendServiceEvent("stop.begin");
    await killProcessTree("realtime", managedServices.realtime);
    managedServices.realtime = null;
    await killProcessTree("memory", managedServices.memory);
    managedServices.memory = null;
    await killProcessTree("llama", managedServices.llama);
    managedServices.llama = null;
    const status = getVoiceServicesStatus();
    sendServiceEvent("stop.completed", status);
    return status;
  })();

  try {
    return await serviceStopPromise;
  } finally {
    serviceStopPromise = null;
  }
}

function getVoiceServicesStatus() {
  return {
    backend: {
      httpBase: BACKEND_HTTP_BASE,
      wsUrl: BACKEND_WS_URL
    },
    llm: {
      httpBase: llamaEndpoint.origin,
      managed: isChildRunning(managedServices.llama),
      pid: managedServices.llama ? managedServices.llama.pid : null,
      logFile: serviceLogFiles.llama
    },
    memory: {
      enabled: MEMORY_ENABLED,
      httpBase: memoryEndpoint.origin,
      managed: isChildRunning(managedServices.memory),
      pid: managedServices.memory ? managedServices.memory.pid : null,
      logFile: serviceLogFiles.memory
    },
    realtime: {
      httpBase: backendEndpoint.origin,
      managed: isChildRunning(managedServices.realtime),
      pid: managedServices.realtime ? managedServices.realtime.pid : null,
      logFile: serviceLogFiles.realtime
    },
    logs: {
      dir: getServiceLogDir()
    }
  };
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function getJarvisSessionId() {
  const sessionId = String(loadConfig().jarvis?.sessionId || "");
  return /^jarvis-[A-Za-z0-9._-]+$/.test(sessionId) ? sessionId : null;
}

function saveJarvisSessionId(sessionId) {
  const normalized = String(sessionId || "");
  if (!/^jarvis-[A-Za-z0-9._-]+$/.test(normalized)) {
    return false;
  }
  const config = loadConfig();
  config.jarvis = { ...(config.jarvis || {}), sessionId: normalized };
  return saveConfig(config);
}

function getJarvisWebUrl() {
  if (!JARVIS_WEB_URL) return null;
  try {
    const url = new URL(JARVIS_WEB_URL);
    const isLoopback = url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost");
    return isLoopback ? url.toString() : null;
  } catch (_) {
    return null;
  }
}

function getReactRendererTarget() {
  if (JARVIS_RENDERER !== "react") return null;
  if (JARVIS_REACT_DEV_URL) {
    try {
      const url = new URL(JARVIS_REACT_DEV_URL);
      const isLoopback = url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost");
      if (isLoopback) return { type: "url", value: url.toString() };
    } catch (_) {
      // Fall through to the packaged local build.
    }
  }
  const indexPath = path.join(__dirname, "renderer-react", "dist", "index.html");
  return pathExists(indexPath, "file") ? { type: "file", value: indexPath } : null;
}

async function setRealtimeSleeping(sleeping) {
  const route = sleeping ? "sleep" : "wake";
  const result = await postJson(`${backendEndpoint.origin}/control/${route}`, {}, 5000);
  if (!result.ok || !result.data || result.data.ok === false) {
    const detail = result.data && (result.data.detail || result.data.error);
    throw new Error(detail || result.error || `无法切换待机状态（HTTP ${result.status || "连接失败"}）`);
  }
  return result.data;
}

async function requestJarvisBridge(route, options = {}) {
  if (!JARVIS_BRIDGE_URL) {
    throw new Error("尚未配置栖络服务");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${JARVIS_BRIDGE_URL.replace(/\/+$/, "")}${route}`, {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error?.message || `Bridge request failed with HTTP ${response.status}`);
    }
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

function jarvisSessionRoute(sessionId, suffix = "") {
  const normalized = String(sessionId || "").trim();
  if (!/^jarvis-[A-Za-z0-9._-]+$/.test(normalized)) {
    throw new Error("无效的会话 ID");
  }
  return `/v1/sessions/${encodeURIComponent(normalized)}${suffix}`;
}

async function listJarvisSessions() {
  return requestJarvisBridge("/v1/sessions");
}

async function createJarvisSession() {
  return requestJarvisBridge("/v1/sessions", { method: "POST" });
}

async function renameJarvisSession(sessionId, name) {
  const normalized = String(name || "").trim();
  if (!normalized) throw new Error("会话名称不能为空");
  return requestJarvisBridge(jarvisSessionRoute(sessionId), {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: normalized.slice(0, 120) }),
  });
}

async function rebaseJarvisSession(sessionId) {
  return requestJarvisBridge(jarvisSessionRoute(sessionId, "/rebase"), { method: "POST" });
}

function createTray() {
  if (tray || !pathExists(WINDOW_ICON_PATH, "file")) {
    return;
  }
  tray = new Tray(WINDOW_ICON_PATH);
  tray.setToolTip("栖络 Qilo");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "显示栖络", click: showMainWindow },
      { type: "separator" },
      {
        label: "退出",
        click: () => {
          quitRequested = true;
          app.quit();
        }
      }
    ])
  );
  tray.on("click", showMainWindow);
}

// Both measurements use desktop DIPs. Only the local character scene can
// subscribe, and only the latest window-relative point leaves this process.
let gazeTimer = null;
function stopGaze() {
  if (gazeTimer !== null) clearInterval(gazeTimer);
  gazeTimer = null;
}

ipcMain.on("character:follow", (event, enabled) => {
  const win = mainWindow;
  if (!win || win.isDestroyed() || event.sender !== win.webContents ||
      !event.sender.getURL().startsWith("file:") || JARVIS_RENDERER !== "react") return;
  stopGaze();
  if (enabled !== true) return;
  let previous = null;
  gazeTimer = setInterval(() => {
    if (win.isDestroyed() || win.webContents.isDestroyed()) return stopGaze();
    if (!win.isVisible() || win.isMinimized()) { previous = null; return; }
    const cursor = screen.getCursorScreenPoint();
    const bounds = win.getContentBounds();
    const zoom = win.webContents.getZoomFactor();
    const x = (cursor.x - bounds.x) / zoom;
    const y = (cursor.y - bounds.y) / zoom;
    const first = previous === null;
    if (!first && previous.x === x && previous.y === y) return;
    previous = { x, y };
    // Within the client area pointermove is faster. The native title bar,
    // window frame and other displays don't generate that DOM event.
    if (!first && x >= 0 && x < bounds.width / zoom && y >= 60 && y < bounds.height / zoom) return;
    win.webContents.send("character:pointer", previous);
  }, 40);
});

let parkedBounds = null;
function createWindow() {
  const jarvisWebUrl = getJarvisWebUrl();
  const reactRenderer = getReactRendererTarget();
  writeElectronDiagnostic("renderer.target", {
    renderer: JARVIS_RENDERER,
    web: Boolean(jarvisWebUrl),
    react: reactRenderer?.type || null,
    path: reactRenderer?.value || jarvisWebUrl || path.join(__dirname, "renderer", "index.html")
  });
  if (JARVIS_RENDERER === "react" && !reactRenderer) {
    writeElectronDiagnostic("renderer.react_unavailable", {
      devUrl: Boolean(JARVIS_REACT_DEV_URL),
      fallback: "legacy"
    });
  }
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    ...(parkedBounds?.bounds || {}),
    minWidth: 1180,
    minHeight: 760,
    frame: !jarvisWebUrl,
    titleBarStyle: jarvisWebUrl ? "default" : "hidden",
    backgroundColor: "#f4efe7",
    icon: pathExists(WINDOW_ICON_PATH, "file") ? WINDOW_ICON_PATH : undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // The voice transport must keep receiving audio while the tray window
      // is hidden or minimized. Electron's default background throttling can
      // otherwise delay VAD/UI events after returning from the tray.
      backgroundThrottling: false
    }
  });

  // Warm local recall while the user is composing, never on health polls.
  const created = mainWindow;
  const restoreMaximized = parkedBounds?.maximized;
  parkedBounds = null;
  resident.attach(created, () => isTextOnlyInstall() && !JARVIS_WEB_URL && !managedServices.realtime, () => {
    if (created !== mainWindow || !tray || tray.isDestroyed() || quitRequested || JARVIS_WEB_URL ||
        managedServices.realtime || serviceStartPromise || serviceStopPromise ||
        !created.webContents.getURL().startsWith("file:")) return;
    parkedBounds = {bounds:created.getNormalBounds(), maximized:created.isMaximized()};
    created.destroy();
  });
  let lastPrepare = 0;
  function prepareRecall() {
    if (Date.now() - lastPrepare < 30000) return;
    lastPrepare = Date.now();
    if (JARVIS_BRIDGE_URL && !JARVIS_WEB_URL) {
      void requestJarvisBridge("/v1/memory/prepare", {
        method: "POST", headers: { "X-Qilo-Desktop": "1" },
      }).catch(() => {});
    }
  }
  mainWindow.on("focus", prepareRecall);
  mainWindow.webContents.on("before-input-event", prepareRecall);
  const onPrepare = event => {
    if (event.sender === created.webContents && event.senderFrame === created.webContents.mainFrame) prepareRecall();
  };
  ipcMain.on("resident:prepare", onPrepare);
  created.once("closed", () => ipcMain.removeListener("resident:prepare", onPrepare));
  mainWindow.once("ready-to-show", () => {
    if (restoreMaximized) mainWindow.maximize();
    mainWindow.show();
  });

  // Some Windows GPU/frameless combinations never emit ready-to-show even
  // though the renderer finished loading. Keep the native voice host visible
  // once its document is ready instead of leaving only a tray process behind.
  mainWindow.webContents.on("did-finish-load", () => {
    rendererRecoveryAttempts = 0;
    rendererRecoveryWindowStartedAt = 0;
    writeElectronDiagnostic("renderer.did_finish_load");
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }
  });

  mainWindow.webContents.on("did-start-loading", () => {
    stopGaze();
    writeElectronDiagnostic("renderer.did_start_loading");
  });

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    writeElectronDiagnostic("renderer.did_fail_load", {
      errorCode,
      errorDescription,
      validatedURL,
      isMainFrame
    });
    if (isMainFrame && errorCode !== -3) {
      scheduleRendererRecovery(`load:${errorCode}`);
    }
  });

  mainWindow.webContents.on("console-message", (_event, level, message, line, sourceId) => {
    writeElectronDiagnostic("renderer.console", { level, message, line, sourceId });
  });

  mainWindow.webContents.on("unresponsive", () => {
    writeElectronDiagnostic("renderer.unresponsive");
  });

  mainWindow.webContents.on("responsive", () => {
    writeElectronDiagnostic("renderer.responsive");
  });

  mainWindow.webContents.on("render-process-gone", (_event, details = {}) => {
    writeElectronDiagnostic("renderer.process_gone", {
      reason: details.reason || null,
      exitCode: details.exitCode ?? null,
      frame: details.frame ?? null
    });
    if (details.reason && details.reason !== "clean-exit") {
      scheduleRendererRecovery(`render-process:${details.reason}`);
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("close", (event) => {
    if (quitRequested) {
      return;
    }
    event.preventDefault();
    mainWindow.hide();
  });

  mainWindow.on("closed", () => {
    stopGaze();
    if (rendererRecoveryTimer) {
      clearTimeout(rendererRecoveryTimer);
      rendererRecoveryTimer = null;
    }
    mainWindow = null;
  });

  if (jarvisWebUrl) {
    mainWindow.loadURL(jarvisWebUrl);
  } else if (reactRenderer?.type === "url") {
    mainWindow.loadURL(reactRenderer.value);
  } else if (reactRenderer?.type === "file") {
    mainWindow.loadFile(reactRenderer.value);
  } else {
    mainWindow.loadFile(path.join(__dirname, "renderer", "index.html"));
  }
}

app.whenReady().then(() => {
  ipcMain.handle("window:minimize", () => {
    if (mainWindow) {
      mainWindow.minimize();
    }
  });

  ipcMain.handle("window:toggle-maximize", () => {
    if (!mainWindow) {
      return false;
    }
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });

  ipcMain.handle("window:close", () => {
    if (mainWindow) {
      mainWindow.close();
    }
  });

  ipcMain.handle("window:is-maximized", () => {
    return mainWindow ? mainWindow.isMaximized() : false;
  });

  ipcMain.handle("app:hide-window", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
    }
  });

  ipcMain.handle("app:get-info", () => {
    return {
      name: app.getName(),
      version: app.getVersion()
    };
  });

  const speech = require("./speech-settings.cjs").speechSettings(path.resolve(REPO_ROOT, "../jarvis/runtime"))
  ipcMain.handle("speech:get", () => speech.read())
  ipcMain.handle("speech:save", (event, values) => {
    if (event.sender !== mainWindow?.webContents || JARVIS_WEB_URL) throw new Error("请在本地桌面设置中切换")
    return speech.save(values)
  })
  const qiloHome = path.resolve(REPO_ROOT,"../jarvis")
  const textOnly = isTextOnlyInstall()
  let components
  ipcMain.handle("qilo:components",async(event,op)=>{
    if(event.sender !== mainWindow?.webContents || JARVIS_WEB_URL)throw Error("Desktop only")
    components ||= require("./components.cjs").componentManager(qiloHome,dialog,shell)
    if(typeof op==="string"&&op.startsWith("mode:")){
      if(serviceStartPromise||serviceStopPromise)throw Error("请等语音服务就绪后再切换")
      const info=await components(mainWindow,"read")
      if(info.job)throw Error("请等待下载完成")
      if(isChildRunning(managedServices.realtime)){
        const current=await fetchJson(backendEndpoint.origin+"/health")
        if(!current.ok||current.data?.voice_active||current.data?.connections)throw Error("请先结束当前语音连接")
        await stopVoiceServices()
      }
      profiles.save(op.slice(5))
      op="read"
    }
    if(op==="voice"&&!fs.existsSync(path.join(profileDir,"voice-profile.json"))&&profiles.read().profile==="cloud"){
      // Downloading voice packs from Storage must not switch a cloud user's routing.
      profiles.save("cloud")
    }
    return {...await components(mainWindow,op),...profiles.read()}
  })
  const textPrompt=require("./text-stream.cjs").textStream("http://127.0.0.1:"+Number(process.env.JARVIS_PORT||3030),
    data=>mainWindow?.webContents.send("qilo:text-event",data))
  ipcMain.on("qilo:text",(event,message)=>{
    if(event.sender===mainWindow?.webContents && event.senderFrame===event.sender.mainFrame &&
       localView(event.sender) && !JARVIS_WEB_URL)void textPrompt(message)
  })
  ipcMain.handle("backend:get-config", () => {
    const bridgeManaged = Boolean(JARVIS_BRIDGE_URL);
    const llmConfig = bridgeManaged ? null : loadLlmConfig();
    return {
      textOnly:isTextOnlyInstall(), ...profiles.read(),
      needsMobile:fs.existsSync(path.join(qiloHome,"runtime/compact-base"))&&!fs.existsSync(path.join(qiloHome,"runtime/mobile-env/mobile.ready")),
      httpBase: BACKEND_HTTP_BASE,
      wsUrl: BACKEND_WS_URL,
      bridgeUrl: JARVIS_BRIDGE_URL,
      bridgeManaged,
      streamingVoice: bridgeManaged || process.env.JARVIS_VOICE_PROFILE === "streaming",
      finalAsr: process.env.JARVIS_ASR_REFINE !== "0" && fs.existsSync(path.join(
        process.env.JARVIS_FINAL_ASR_DIR || path.resolve(REPO_ROOT, "../jarvis/runtime/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17"),
        "model.int8.onnx")),
      localSpeech: profiles.read().voice,
      llmMode: bridgeManaged ? "bridge" : (llmConfig?.mode || "local"),
      llmModel: bridgeManaged ? JARVIS_BRIDGE_MODEL : (llmConfig?.api?.model || ""),
      asrMode: String(process.env.MINIMIND_ASR_MODE || "local").toLowerCase(),
      ttsMode: String(process.env.MINIMIND_TTS_MODE || "local").toLowerCase(),
      wakeWordPhrase: process.env.MINIMIND_WAKE_WORD_PHRASE || "小爱同学",
      assistantName: process.env.JARVIS_ASSISTANT_NAME || "栖络"
    };
  });
  ipcMain.handle("assets:get-resource-status", () => getResourceStatus());
  ipcMain.handle("path:get-info", (_event, targetPath) => getPathInfo(targetPath));

  ipcMain.handle("voice-services:start", (_event, ttsOptions) => startVoiceServices(ttsOptions));
  ipcMain.handle("voice-services:stop", () => stopVoiceServices());
  ipcMain.handle("voice-services:get-status", () => getVoiceServicesStatus());
  ipcMain.handle("voice-services:set-sleeping", (_event, sleeping) => setRealtimeSleeping(Boolean(sleeping)));
  ipcMain.handle("voice-logging:get-state", () => getVoiceLoggingState());
  ipcMain.handle("voice-logging:set-enabled", (_event, enabled) => setVoiceLoggingEnabled(enabled));
  ipcMain.handle("voice-services:open-log-folder", () => shell.openPath(getServiceLogDir()));

  ipcMain.handle("llm:show-model-file-dialog", async () => {
    if (!mainWindow) {
      return { canceled: true, filePaths: [] };
    }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "选择 LLM 模型文件",
      filters: [
        { name: "GGUF 模型", extensions: ["gguf"] },
        { name: "所有文件", extensions: ["*"] }
      ],
      properties: ["openFile"]
    });
    return result;
  });

  ipcMain.handle("llm:get-model-path", () => {
    const config = loadLlmConfig();
    return config.modelPath || null;
  });

  ipcMain.handle("llm:set-model-path", (_event, modelPath) => {
    const config = loadLlmConfig();
    config.modelPath = modelPath || null;
    return saveLlmConfig(config);
  });

  ipcMain.handle("llm:get-config", () => loadLlmConfig());

  ipcMain.handle("llm:set-config", (_event, incoming) => {
    const current = loadLlmConfig();
    const next = incoming && typeof incoming === "object" ? incoming : {};
    const merged = {
      ...current,
      ...next,
      mode: next.mode === "api" ? "api" : "local",
      api: { ...current.api, ...(next.api || {}) }
    };
    return saveLlmConfig(merged);
  });

  ipcMain.handle("llm:get-model-info", (_event, modelPath) => {
    if (!modelPath || !fs.existsSync(modelPath)) {
      return { exists: false, name: null, size: null };
    }
    try {
      const stats = fs.statSync(modelPath);
      const name = path.basename(modelPath);
      const sizeMB = Math.round(stats.size / (1024 * 1024));
      const sizeGB = (stats.size / (1024 * 1024 * 1024)).toFixed(2);
      return {
        exists: true,
        name,
        size: sizeMB >= 1024 ? `${sizeGB} GB` : `${sizeMB} MB`,
        sizeBytes: stats.size
      };
    } catch (error) {
      return { exists: false, name: null, size: null, error: error.message };
    }
  });

  ipcMain.handle("lora:scan-local", () => {
    try {
      return { models: scanLoraDirectory() };
    } catch (error) {
      console.error("Failed to scan LoRA directory:", error);
      return { models: [], error: error.message };
    }
  });

  ipcMain.handle("tts:show-audio-file-dialog", async () => {
    if (!mainWindow) {
      return { canceled: true, filePaths: [] };
    }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "选择参考音频文件",
      filters: [
        { name: "音频文件", extensions: ["wav", "mp3", "flac", "ogg", "m4a", "aac"] },
        { name: "所有文件", extensions: ["*"] }
      ],
      properties: ["openFile"]
    });
    return result;
  });

  ipcMain.handle("tts:get-config", () => {
    return loadTtsConfig();
  });

  ipcMain.handle("tts:save-config", (_event, ttsConfig) => {
    return saveTtsConfig(ttsConfig);
  });

  ipcMain.handle("assets:get-root", () => {
    const configured = loadAssetsRoot();
    const resolved = getAssetsRoot();
    return {
      configuredPath: configured,
      resolvedPath: resolved,
      source: getAssetsRootSource(),
      exists: pathExists(resolved, "directory"),
      defaultPath: getDefaultAssetsRoot(),
      envOverride: process.env.MINIMIND_ASSETS_ROOT || null
    };
  });

  ipcMain.handle("assets:choose-root", async () => {
    if (!mainWindow) {
      return { canceled: true };
    }
    const result = await dialog.showOpenDialog(mainWindow, {
      title: "选择 assets 资源文件夹",
      properties: ["openDirectory"]
    });
    if (result.canceled || !result.filePaths || result.filePaths.length === 0) {
      return { canceled: true };
    }
    const chosen = result.filePaths[0];
    saveAssetsRoot(chosen);
    return { canceled: false, path: chosen };
  });

  ipcMain.handle("assets:set-root", (_event, assetsRoot) => {
    return saveAssetsRoot(assetsRoot);
  });

  ipcMain.handle("assets:clear-root", () => {
    return saveAssetsRoot(null);
  });

  if(nativeHost){
    mainWindow=nativeHost.view
    let last=0
    ipcMain.on("resident:prepare",()=>{
      if(!JARVIS_BRIDGE_URL||Date.now()-last<30000)return
      last=Date.now()
      void requestJarvisBridge("/v1/memory/prepare",{method:"POST",headers:{"X-Qilo-Desktop":"1"}}).catch(()=>{})
    })
  }else{
    createWindow();
    createTray();
  }
  if (!textOnly && !JARVIS_WEB_URL && process.env.JARVIS_PREWARM === "1") {
    void startVoiceServices().catch(() => sendServiceEvent("start.error", {service:"realtime"}));
  }
  const personal = JARVIS_WEB_URL || process.env.QILO_TEST_PROFILE ? null : require("./personal.cjs").createPersonal(
    path.resolve(REPO_ROOT,"../jarvis"),()=>mainWindow)


  app.on("activate", () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createWindow();
      return;
    }

    showMainWindow();
  });
  ipcMain.handle("jarvis:models", (event, input) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame ||
        JARVIS_WEB_URL || !localView(event.sender) ||
        !["models","test","apply","remove","speechApi"].includes(input?.type)) return {ok:false};
    const dir = path.resolve(REPO_ROOT,"../jarvis");
    if(input.type==="speechApi"){
      if(!["asr","tts"].includes(input.kind))return {ok:false};
      // Opening settings with built-in speech should not start two Python processes.
      if(input.op==="read"&&!fs.existsSync(path.join(profileDir,"models",input.kind+".profile"))){
        return {ok:true,data:{}};
      }
      const python=path.join(dir,"runtime/pipecat-env/Scripts/python.exe");
      return new Promise(resolve=>{
        const proc=execFile(python,["-B","-X","utf8",path.join(REPO_ROOT,"realtime/custom_speech.py")],
          {cwd:dir,timeout:35000,windowsHide:true},(error,stdout)=>{
            if(!error)try{return resolve(JSON.parse(stdout))}catch{}
            resolve({ok:false});
          });
        proc.stdin.on("error",()=>{});
        proc.stdin.end(JSON.stringify(input));
      });
    }
    const script = path.join(dir,"agent-bridge/model-hub.mjs");
    const options = fs.existsSync(path.join(dir,".env")) ? ["--env-file=.env"] : [];
    return new Promise(resolve => {
      const proc = execFile("node",[...options,script],{cwd:dir,timeout:30000,windowsHide:true},
        (error,stdout)=>{
          if(!error)try{return resolve(JSON.parse(stdout))}catch{}
          resolve({ok:false});
        });
      proc.stdin.on("error",()=>{});
      proc.stdin.end(JSON.stringify({scope:"desktop",id:"desktop",m:input})+"\n");
    });
  });
  const subscriptions=new Map();
  ipcMain.on("qilo:flow",(event,token,device)=>{
    const sender=event.sender;
    if(sender!==mainWindow?.webContents||event.senderFrame!==sender.mainFrame||
       JARVIS_WEB_URL||!localView(sender)||typeof token!=="string")return;
    if(device===null){subscriptions.get(token)?.();return}
    if(typeof device!=="string"||!device||device.length>120)return;
    subscriptions.get(token)?.();
    if(subscriptions.size>=3)return;
    let child,timer,closed=false,delay=1200;
    const close=()=>{
      subscriptions.delete(token);closed=true;clearTimeout(timer);
      if(child&&child.exitCode===null)child.kill();
      sender.removeListener("destroyed",close);
      sender.removeListener("did-start-navigation",close);
    };
    sender.once("destroyed",close);
    sender.once("did-start-navigation",close);
    subscriptions.set(token,close);
    function connect(){
      if(closed||sender.isDestroyed())return;
      const entry=path.resolve(REPO_ROOT,"../jarvis/mesh/terminal.py");
      child=spawn("python",["-B","-X","utf8",entry,"follow"],{windowsHide:true,stdio:["pipe","pipe","ignore"]});
      child.on("error",()=>{});
      child.stdin.on("error",()=>{});
      child.stdin.end(JSON.stringify(device));
      const lines=require("node:readline").createInterface({input:child.stdout});
      lines.on("line",raw=>{
        if(closed||sender.isDestroyed())return;
        try{
          const kernel=JSON.parse(raw);
          if(!Array.isArray(kernel.plugins))return;
          delay=1200;sender.send("qilo:flow-data",{token,kernel});
        }catch{}
      });
      child.once("close",()=>{
        if(closed||sender.isDestroyed())return;
        sender.send("qilo:flow-data",{token,kernel:null});
        timer=setTimeout(connect,delay);delay=Math.min(15000,2*delay);
      });
    }
    connect();
  });
  ipcMain.handle("jarvis:kernel", async (event, input) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== mainWindow.webContents.mainFrame ||
        JARVIS_WEB_URL || !localView(event.sender)) return null;
    if(input?.op==="equipment"){
      return require(path.join(qiloHome,"mesh/devices.cjs")).registry()(input)
    }
    if(input?.op==="personal"&&personal){
      try{return await personal(input)}catch{return {error:"本机助手暂不可用"}}
    }
    if(input?.op==="tools"){
      const id=getJarvisSessionId();
      if(!id)return {error:"请先打开桌面对话"};
      const base="http://127.0.0.1:"+Number(process.env.JARVIS_PORT||3030);
      const options={signal:AbortSignal.timeout(6500)};
      if(input.switchTool)Object.assign(options,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({switchTool:input.switchTool,enabled:input.enabled})});
      const res=await fetch(base+"/v1/sessions/"+encodeURIComponent(id)+"/tools",options);
      if(!res.ok)return {error:res.status===409?"请等待本轮对话结束":"工具列表暂不可用"};
      return await res.json();
    }
    if(!["list","run","toggle","approve","cancel","retry","drive","bind","permission","talk","halt","routes","history","initiative"].includes(input?.op))return null;
    const nativeWindow=mainWindow;
    input={...input,file:null,tests:"syntax"};
    if(input.op==="bind"&&!input.remove){
      const pick=await dialog.showOpenDialog(nativeWindow,{title:"授权一个 Git 项目",properties:["openDirectory"]});
      if(pick.canceled)return {cancelled:true};
      const choose=await dialog.showMessageBox(nativeWindow,{type:"warning",title:"编程代理授权",
        message:"允许此配对设备在独立分支修改 "+path.basename(pick.filePaths[0])+"？",
        detail:"选中的源码和必要的测试报错会发给桌面模型。建议仅做静态检查。信任项目测试将允许自动执行修改后的代码，可访问当前 Windows 用户的文件，请仅对完全可信的项目和设备启用。",
        buttons:["仅静态检查","信任 Python 测试","信任 Node 测试","取消"],defaultId:0,cancelId:3});
      if(![0,1,2].includes(choose.response))return {cancelled:true};
      input.file=pick.filePaths[0];input.tests=["syntax","python","node"][choose.response];
    }
    if(input.op==="drive"&&input.action==="upload"){
      const r=await dialog.showOpenDialog(nativeWindow,{title:"添加文件至私人资料库",properties:["openFile"]});
      if(r.canceled)return {cancelled:true};
      input.file=r.filePaths[0];
    }
    if(input.op==="drive"&&input.action==="download"){
      const r=await dialog.showSaveDialog(nativeWindow,{title:"另存为新文件",defaultPath:path.basename(input.name||"文档")});
      if(r.canceled)return {cancelled:true};
      input.file=r.filePath;
    }
    const entry=path.resolve(REPO_ROOT,"../jarvis/mesh/terminal.py");
    return new Promise(resolve=>{
      const proc=execFile("python",["-B","-X","utf8",entry],{windowsHide:true,timeout:input.op==="drive"?100000:15000,maxBuffer:524288},
        (err,stdout)=>{if(!err)try{return resolve(JSON.parse(stdout))}catch{}resolve(null)});
      proc.stdin.on("error",()=>{});
      proc.stdin.end(JSON.stringify(input));
    });
  });
  ipcMain.handle("jarvis:computer-load", event => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame ||
        JARVIS_WEB_URL || !localView(event.sender)) return null;
    const os = require("node:os");
    let total=0, idle=0;
    for (const {times} of os.cpus()) {
      total+=times.user+times.nice+times.sys+times.idle+times.irq;
      idle+=times.idle;
    }
    return {total,idle,memory:os.totalmem(),free:os.freemem(),uptime:os.uptime()};
  });
  ipcMain.handle("jarvis:mesh-status", async (event) => {
    if (event.sender !== mainWindow?.webContents || JARVIS_WEB_URL ||
        process.env.JARVIS_MESH_DISABLED === "1") return null;
    const meshDir = path.join(process.env.LOCALAPPDATA || app.getPath("userData"), "JarvisMesh");
    if (!["direct.txt", "hub.pem", "admin.token"].every(file => fs.existsSync(path.join(meshDir, file)))) return null;
    const bundled = path.resolve(REPO_ROOT, "../jarvis/mesh/island.py");
    const entry = fs.existsSync(bundled) ? bundled : path.resolve(REPO_ROOT, "../mesh/island.py");
    if (!fs.existsSync(entry)) return null;
    return new Promise((resolve) => {
      const idle = powerMonitor.getSystemIdleState(90);
      execFile("python", ["-B", entry, "desktop", idle], {
        timeout: 5500, maxBuffer: 16384, windowsHide: true,
      }, (error, stdout) => {
        if (error) return resolve({ offline: true });
        try { resolve(JSON.parse(stdout)); } catch { resolve({ offline: true }); }
      });
    });
  });
  ipcMain.handle("jarvis:phone-open", async event => {
    if (event.sender !== mainWindow?.webContents || JARVIS_WEB_URL || !localView(event.sender)) return;
    const folder = path.join(process.env.LOCALAPPDATA || app.getPath("userData"), "JarvisMesh");
    const url = "http://127.0.0.1:19446/";
    const probe = () => fetch(url, {signal:AbortSignal.timeout(3500),redirect:"error"}).catch(()=>null);
    let res=await probe();
    if(!res){
      const home=path.resolve(REPO_ROOT, "../jarvis");
      const mobile=path.join(home,"runtime","mobile-env");
      const python=path.join(mobile,"Scripts","pythonw.exe");
      if(!fs.existsSync(path.join(mobile,"mobile.ready"))||!fs.existsSync(python)) throw new Error("Gateway missing");
      const child=spawn(python,["-B",path.join(home,"mesh","gateway.py")],{
        cwd:home,windowsHide:true,detached:true,stdio:"ignore"
      });
      child.on("error",()=>sendServiceEvent("start.error",{service:"gateway"}));
      child.unref();
      for(let attempt=0;attempt<32&&!res;attempt++){
        await new Promise(resolve=>setTimeout(resolve,250));
        res=await probe();
      }
    }
    if(!res)throw new Error("Device center unavailable");
    if (!res.ok) throw new Error("Offline");
    fs.mkdirSync(folder,{recursive:true});
    fs.writeFileSync(path.join(folder,"current-session.txt"),getJarvisSessionId() || "");
    if(!isTextOnlyInstall())void startVoiceServices().catch(() => sendServiceEvent("start.error", {service:"realtime"}));
    return shell.openExternal(url);
  });
  ipcMain.handle("jarvis:mesh-open", (event) => {
    if (event.sender === mainWindow?.webContents && !JARVIS_WEB_URL)
      return shell.openExternal("https://127.0.0.1:19443/");
  });
  ipcMain.handle("jarvis:list-sessions", () => listJarvisSessions());
  ipcMain.handle("jarvis:create-session", () => createJarvisSession());
  ipcMain.handle("jarvis:rename-session", (_event, sessionId, name) => renameJarvisSession(sessionId, name));
  ipcMain.handle("jarvis:rebase-session", (_event, sessionId) => rebaseJarvisSession(sessionId));
  ipcMain.handle("jarvis:get-session-id", () => getJarvisSessionId());
  ipcMain.handle("jarvis:set-session-id", (_event, sessionId) => saveJarvisSessionId(sessionId));
});

app.on("window-all-closed", () => {
  if (quitRequested && process.platform !== "darwin") {
    app.quit();
  }
});

let quitAfterCleanup = false;

app.on("before-quit", (event) => {
  if (quitAfterCleanup) {
    return;
  }
  quitRequested = true;
  event.preventDefault();
  quitAfterCleanup = true;
  stopVoiceServices()
    .catch((error) => sendServiceEvent("stop.error", { message: error.message }))
    .finally(() => app.exit(0));
});
