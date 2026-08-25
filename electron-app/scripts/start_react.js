const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const electron = require("electron");
const appRoot = path.join(__dirname, "..");
const reactEntry = path.join(appRoot, "renderer-react", "dist", "index.html");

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
