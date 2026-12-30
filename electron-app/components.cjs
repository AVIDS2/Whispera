const fs=require("node:fs"), path=require("node:path")
const {spawn}=require("node:child_process")

function componentManager(home,dialog,shell){
  const runtime=path.join(home,"runtime")
  const control=require(path.join(home,"distribution","storage.cjs")).storage(runtime)
  let job=null,stage="",result=""
  const ready=name=>fs.existsSync(path.join(runtime,name))
  function info(){
    const state=control.read()
    return {...state,installation:path.dirname(home),voice:ready("streaming.enabled")&&ready("melo.enabled"),
      mobile:ready("mobile-env/mobile.ready"),memory:ready("memory.enabled"),job,stage,result,external:!!process.env.JARVIS_DATA_ROOT&&!process.env.QILO_STORAGE}
  }
  function install(pkg){
    if(job||control.read().pending||!["voice","memory","mobile","cloud","turn","moss"].includes(pkg))return
    const script=path.join(home,"distribution","Optional.ps1")
    job=pkg;stage="packages";result=""
    const child=spawn(path.join(process.env.SystemRoot,"System32","WindowsPowerShell","v1.0","powershell.exe"),
      ["-NoProfile","-ExecutionPolicy","RemoteSigned","-File",script,"-Component",pkg],
      {windowsHide:true,cwd:home,stdio:["ignore","pipe","pipe"]})
    child.stderr.resume()
    let buf=""
    child.stdout.on("data",data=>{
      const lines=(buf+data.toString()).split(/\r?\n/)
      buf=lines.pop()
      for(const line of lines)if(/^J9:(packages|memory|voice|check|mobile|bytes:)/.test(line))stage=line.slice(3)
    })
    child.once("error",()=>{result="error"})
    child.once("close",code=>{job=null;result=code===0?"done":"error"})
  }
  return async (win,op)=>{
    await fs.promises.mkdir(runtime,{recursive:true})
    if(op==="open")await shell.openPath(control.read().active)
    if(!job&&op==="cancel")await control.plan(null)
    if(!job&&op==="choose"&&!info().external){
      const pick=await dialog.showOpenDialog(win,{title:"选择存储位置",properties:["openDirectory","createDirectory"]})
      if(!pick.canceled&&pick.filePaths[0]){
        const dest=path.join(pick.filePaths[0],"Qilo Data")
        const bytes=await control.validate(control.read().active,dest)
        const answer=await dialog.showMessageBox(win,{type:"question",buttons:["取消","确认更改"],defaultId:0,cancelId:0,
          message:"将个人数据存到这里？",detail:dest+"\n\n下次完整启动时复制并校验约 "+Math.ceil(bytes/1048576)+" MB 文件，保留原目录。请使用只有自己能访问的本地文件夹。"})
        if(answer.response===1&&!job)await control.plan(dest)
      }
    }
    if(["voice","memory","mobile","cloud","turn","moss"].includes(op))install(op)
    return info()
  }
}
module.exports={componentManager}
