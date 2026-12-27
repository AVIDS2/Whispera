const fs = require("node:fs")
const path = require("node:path")

function speechSettings(root, env = process.env) {
  const file = path.join(root, "speech.json")
  const cloud = env.JARVIS_ALLOW_CLOUD_TTS === "1"
  const lab = path.join(root,"voice-lab")
  const installed = name => fs.existsSync(path.join(lab,name+".ready")) &&
    fs.existsSync(path.join(lab,"env",process.platform === "win32" ? "Scripts/python.exe" : "bin/python"))
  const valid = {
    engine: ["melo", "moss", "m5", "pocket", "cosy", ...(cloud ? ["doubao","qwen-live"] : [])],
    style: ["natural", "warm", "bright", "calm"],
    mode: ["auto", "full", "half"],
  }
  function cosyInstalled() {
    try {
      const dir = fs.readFileSync(path.join(root, "cosy-model", ".verified"), "ascii").trim()
      return ["cosy-env","cosy-cpu"].includes(dir) &&
        fs.existsSync(path.join(root, dir, process.platform === "win32" ? "Scripts/python.exe" : "bin/python")) &&
        fs.existsSync(path.join(root, "cosy-inference", "cosyvoice3.yaml"))
    } catch { return false }
  }
  const available = () => ({
    melo: fs.existsSync(path.join(root, "melo.enabled")),
    cosy: cosyInstalled(),
    moss: installed("moss"), m5: installed("m5"), pocket: installed("pocket"),
    turn: installed("turn") && env.JARVIS_TURN_CONTROLLER !== "0",
    cloud,
    doubao: cloud && Boolean(env.DOUBAO_TTS_API_KEY || (env.DOUBAO_TTS_APP_ID && env.DOUBAO_TTS_ACCESS_TOKEN)),
    "qwen-live": cloud && Boolean(env.DASHSCOPE_API_KEY),
  })
  const read = () => {
    let values = {}
    try { values = JSON.parse(fs.readFileSync(file, "utf8")) } catch {}
    return { ...Object.fromEntries(Object.entries(valid).map(([key, items]) =>
      [key, items.includes(values?.[key]) ? values[key] : items[0]])), available: available() }
  }
  return { read, save(values) {
    const next = {}
    for (const [key, choices] of Object.entries(valid)) {
      if (!choices.includes(values?.[key])) throw new Error("无效的语音选项")
      next[key] = values[key]
    }
    if (next.engine !== "melo" && !available()[next.engine]) throw new Error("请先配置所选引擎")
    fs.mkdirSync(root, {recursive:true})
    const tmp = file + "." + process.pid + ".tmp"
    fs.writeFileSync(tmp, JSON.stringify(next))
    fs.renameSync(tmp, file)
    return read()
  }}
}

module.exports = { speechSettings }
