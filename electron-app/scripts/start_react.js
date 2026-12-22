const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const electron = require("electron");
const appRoot = path.join(__dirname, "..");
const reactEntry = path.join(appRoot, "renderer-react", "dist", "index.html");
const jarvisRoot = path.resolve(appRoot, "..", "..", "jarvis");

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}

// Keep the direct renderer command equivalent to jarvis/run.ps1 for local UI
// work. The shell launcher still owns the normal production startup path.
loadEnvFile(path.join(jarvisRoot, ".env"));
if (fs.existsSync(path.join(jarvisRoot, "runtime", "streaming.enabled"))) {
  process.env.JARVIS_VOICE_PROFILE ||= "streaming";
}
if (process.env.JARVIS_VOICE_PROFILE === "streaming") {
  if (fs.existsSync(path.join(jarvisRoot, "runtime", "melo.enabled"))) {
    process.env.JARVIS_STREAMING_TTS ||= "melo";
  }
  process.env.JARVIS_MODEL = process.env.JARVIS_STREAMING_MODEL || "deepseek-v4-flash";
}
const voicePython = path.join(jarvisRoot, "runtime", "pipecat-env", "Scripts", "python.exe");
if (fs.existsSync(voicePython)) process.env.PYTHON ||= voicePython;
if (process.env.JARVIS_PORT) {
  process.env.MINIMIND_JARVIS_BRIDGE_URL ||= `http://127.0.0.1:${process.env.JARVIS_PORT}`;
  process.env.MINIMIND_JARVIS_BRIDGE_MODEL ||= process.env.JARVIS_MODEL || "mimo-v2.6-flash";
  process.env.MINIMIND_BACKEND_HTTP_BASE ||= "http://127.0.0.1:8111";
  process.env.MINIMIND_BACKEND_WS_URL ||= "ws://127.0.0.1:8111/ws/realtime";
  process.env.MINIMIND_ASR_MODE ||= "cloud";
  process.env.MINIMIND_TTS_MODE ||= "cloud";
  process.env.MINIMIND_MEMORY_ENABLED ||= "0";
  process.env.PYTHON ||= path.join(jarvisRoot, ".venv", "Scripts", "python.exe");
}

if (!fs.existsSync(reactEntry)) {
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  const build = spawnSync(npmCommand, ["run", "build:react"], {
    cwd: appRoot,
    env: process.env,
    stdio: "inherit"
  });
  if (build.status !== 0) process.exit(build.status || 1);
}

const child = spawn(electron, [path.join(__dirname, "..")], {
  cwd: appRoot,
  env: { ...process.env, JARVIS_RENDERER: "react", JARVIS_WEB_URL: "" },
  stdio: "inherit"
});

child.on("close", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exitCode = code ?? 0;
});
