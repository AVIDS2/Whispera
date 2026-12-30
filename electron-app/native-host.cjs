// Tauri owns the window. The existing desktop service handlers communicate
// with that one parent only, over private pipes. No localhost RPC listener.
const {EventEmitter}=require("node:events")
const {execFile,spawn}=require("node:child_process")
const path=require("node:path")
const readline=require("node:readline")
const out=p=>process.stdout.write(JSON.stringify(p)+"\n")
console.log=console.info=console.error
let idle="locked", quitting=false
const userData=process.env.QILO_TEST_PROFILE||path.join(process.env.APPDATA,"Whispera")
const app=Object.assign(new EventEmitter(),{
  getName:()=>"栖络 Qilo",getVersion:()=>"0.9.2",getPath:()=>userData,isPackaged:false,
  whenReady:()=>Promise.resolve(),quit(){
    if(quitting)return
    quitting=true
    app.emit("before-quit",{preventDefault(){}})
  },exit:code=>process.exit(code)
})
const handlers=new Map()
const ipcMain=new EventEmitter()
ipcMain.handle=(key,fn)=>handlers.set(key,fn)
const sender=Object.assign(new EventEmitter(),{
  isDestroyed:()=>quitting,send:(event,value)=>out({event,value}),
  getURL:()=>"http://tauri.localhost/",mainFrame:{}
})
const view={webContents:sender,isDestroyed:()=>quitting,show:()=>out({event:"_show"}),focus:()=>{}}
const winPS=path.join(process.env.SystemRoot,"System32/WindowsPowerShell/v1.0/powershell.exe")
function windows(code,payload={}){
  return new Promise((resolve,reject)=>{
    const head="$ErrorActionPreference='Stop';[Console]::InputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);$p=[Console]::In.ReadToEnd()|ConvertFrom-Json;Add-Type -AssemblyName System.Windows.Forms;"
    const child=execFile(winPS,["-NoProfile","-NonInteractive","-STA","-Command",head+code],
      {windowsHide:true,maxBuffer:24*1024*1024,timeout:180000},(err,value)=>err?reject(Error("系统操作失败")):resolve(value.trim()))
    child.stdin.on("error",()=>{})
    child.stdin.end(JSON.stringify(payload))
  })
}
const dialog={
  async showOpenDialog(_,opts){
    const folder=opts.properties.includes("openDirectory")
    const file=await windows(folder?
      '$d=New-Object Windows.Forms.FolderBrowserDialog;$d.Description=$p.title;if($d.ShowDialog() -eq "OK"){$d.SelectedPath}':
      '$d=New-Object Windows.Forms.OpenFileDialog;$d.Title=$p.title;if($d.ShowDialog() -eq "OK"){$d.FileName}',opts)
    return {canceled:!file,filePaths:file?[file]:[]}
  },
  async showSaveDialog(_,opts){
    const filePath=await windows('$d=New-Object Windows.Forms.SaveFileDialog;$d.Title=$p.title;$d.FileName=$p.defaultPath;if($d.ShowDialog() -eq "OK"){$d.FileName}',opts)
    return {canceled:!filePath,filePath}
  },
  async showMessageBox(_,opts){
    // Preserve the caller's actual choices. Escape, X and empty results always cancel.
    const value=await windows(`
      [Windows.Forms.Application]::EnableVisualStyles()
      $f=New-Object Windows.Forms.Form
      $f.Text=if($p.title){$p.title}else{"栖络 Qilo"}
      $f.StartPosition="CenterScreen";$f.FormBorderStyle="FixedDialog"
      $f.MaximizeBox=$f.MinimizeBox=$false;$f.Width=540;$f.Height=210+40*$p.buttons.Count
      $f.Tag=$p.cancelId
      $label=New-Object Windows.Forms.Label
      $label.SetBounds(20,18,478,130);$label.Text=$p.message+[Environment]::NewLine+[Environment]::NewLine+$p.detail
      $f.Controls.Add($label)
      for($i=0;$i -lt $p.buttons.Count;$i++){
        $b=New-Object Windows.Forms.Button
        $b.SetBounds(20,(150+40*$i),478,34);$b.Text=$p.buttons[$i];$b.Tag=$i
        $b.Add_Click({$f.Tag=$this.Tag;$f.Close()})
        $f.Controls.Add($b)
        if($i -eq $p.cancelId){$f.CancelButton=$b;$f.ActiveControl=$b}
      }
      [void]$f.ShowDialog();[Console]::Write([string]$f.Tag);$f.Dispose()
    `,opts)
    return {response:/^\d+$/.test(value)&&Number(value)<opts.buttons.length?Number(value):opts.cancelId}
  }
}
const shell={
  openPath(target){spawn("explorer.exe",[target],{windowsHide:true,stdio:"ignore"}).unref();return ""},
  openExternal(url){
    const u=new URL(url)
    if(!["http:","https:"].includes(u.protocol))throw Error("无效链接")
    return windows('Start-Process -FilePath $p.url -WindowStyle Hidden',{url:u.href})
  }
}
ipcMain.handle("external:open",(_,url)=>shell.openExternal(url))
class Notification extends EventEmitter{
  static isSupported(){return true}
  constructor(opts){super();this.opts=opts}
  show(){
    windows('$n=New-Object Windows.Forms.NotifyIcon;$n.Icon=[Drawing.SystemIcons]::Information;$n.Visible=$true;$n.ShowBalloonTip(4500,$p.title,$p.body,"None");Start-Sleep -Seconds 5;$n.Dispose()',this.opts).catch(()=>{})
  }
}
const desktopCapturer={async getSources(){
  const png=await windows('Add-Type -AssemblyName System.Drawing;$r=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$b=[Drawing.Bitmap]::new($r.Width,$r.Height);$g=[Drawing.Graphics]::FromImage($b);$g.CopyFromScreen($r.Location,[Drawing.Point]::Empty,$r.Size);$m=[IO.MemoryStream]::new();$b.Save($m,[Drawing.Imaging.ImageFormat]::Png);[Convert]::ToBase64String($m.ToArray())')
  return [{display_id:"primary",thumbnail:{toPNG:()=>Buffer.from(png,"base64")}}]
}}
module.exports={app,ipcMain,shell,dialog,view,Notification,desktopCapturer,BrowserWindow:null,Tray:null,Menu:null,
  clipboard:{readText:()=>windows('if([Windows.Forms.Clipboard]::ContainsText()){[Windows.Forms.Clipboard]::GetText()}')},
  powerMonitor:{getSystemIdleState:()=>idle},screen:{getPrimaryDisplay:()=>({id:"primary"})}}
if(require.main===module){
  process.env.QILO_NATIVE="1"
  require("./main.js")
  process.stdout.on("error",()=>app.quit())
  const input=readline.createInterface({input:process.stdin,crlfDelay:Infinity})
  input.on("close",()=>app.quit())
  input.on("line",async line=>{
    let id
    try{
      const msg=JSON.parse(line),key=msg.channel
      if(key==="_idle"){idle=msg.value;return}
      if(key==="_quit")return app.quit()
      if(key==="_unload"){sender.emit("did-start-navigation");return}
      id=msg.id
      if(!id||!Array.isArray(msg.args))return
      const ev={sender,senderFrame:sender.mainFrame}
      let value
      if(handlers.has(key))value=await handlers.get(key)(ev,...msg.args)
      else if(["resident:prepare","qilo:text","qilo:flow"].includes(key))ipcMain.emit(key,ev,...msg.args)
      else if(key!=="character:follow")throw Error("桌面命令不可用")
      out({id,value})
    }catch(e){if(id)out({id,error:/^[\u4e00-\u9fa5]/.test(e.message)?e.message:"本机服务调用失败"})}
  })
}
