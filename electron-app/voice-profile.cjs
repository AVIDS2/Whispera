const fs=require("node:fs"), path=require("node:path")
const choices=["cloud","balanced","local"]
function profiles(root,dir=root) {
  const file=path.join(dir,"voice-profile.json")
  const has=name=>fs.existsSync(path.join(root,name))
  const credentials=kind=>fs.existsSync(path.join(dir,"models",kind+".profile"))
  function read(){
    const asr=credentials("asr"),tts=credentials("tts")
    const runtime=has("pipecat-env/Scripts/python.exe")&&(has("streaming.enabled")||has("cloud.enabled"))
    const voice=runtime&&has("streaming.enabled")&&has("melo.enabled")
    const turn=has("voice-lab/turn.ready")&&has("voice-lab/env/Scripts/python.exe")
    const moss=has("voice-lab/moss.ready")&&has("voice-lab/env/Scripts/python.exe")
    let saved
    if(fs.existsSync(file)){
      saved=JSON.parse(fs.readFileSync(file,"utf8")).profile
      if(!choices.includes(saved))throw Error("语音模式配置无效")
    }
    // Existing independent adapters keep their exact routing until explicitly changed.
    const profile=saved||(voice ? (asr||tts?"custom":"local") : "cloud")
    const missing=[]
    if(!runtime)missing.push("语音运行组件")
    if(profile==="local"&&!voice)missing.push("本地语音模型")
    if(profile==="balanced"&&!turn)missing.push("话轮控制器")
    if(profile==="cloud"||profile==="balanced"){
      if(!asr)missing.push("语音识别 API")
      if(!tts)missing.push("语音合成 API")
    }
    return {profile,runtime,voice,turn,moss,asr,tts,missing}
  }
  function save(profile){
    if(!choices.includes(profile))throw Error("无效的运行模式")
    fs.mkdirSync(dir,{recursive:true})
    const tmp=file+"."+process.pid+".tmp"
    fs.writeFileSync(tmp,JSON.stringify({profile}))
    fs.renameSync(tmp,file)
    return read()
  }
  return {read,save}
}
module.exports={profiles}
