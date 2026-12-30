const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),http=require('node:http')
const {execFile}=require('node:child_process')
const platform=process.versions.electron?require('electron'):require('./native-host.cjs')
const {app,clipboard,Notification,dialog,powerMonitor,desktopCapturer}=platform

exports.createPersonal=function(root,windowForEvents){
  const folder=path.join(app.getPath('userData'),'config')
  const file=path.join(folder,'personal.json')
  let cfg={}
  try{cfg=JSON.parse(fs.readFileSync(file,'utf8'))}catch{}
  const save=()=>{
    fs.mkdirSync(folder,{recursive:true})
    fs.writeFileSync(file,JSON.stringify(cfg),{mode:0o600})
  }
  const python=(packet,script='personal')=>new Promise((resolve,reject)=>{
    const runtime=path.join(root,'runtime','pipecat-env','Scripts','python.exe')
    const child=execFile(fs.existsSync(runtime)?runtime:'python',['-B','-X','utf8',path.join(root,'mesh',script+'.py')],{
      cwd:root,windowsHide:true,timeout:script==='knowledge'?245000:90000,maxBuffer:524288
    },(err,out)=>{
      if(err)return reject(Error('本机助手暂不可用'))
      try{resolve(JSON.parse(out))}catch{reject(Error('本机数据读取失败'))}
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(JSON.stringify(packet))
  })
  let watcher,server,browserError='',lastClipboard,wasIdle=false,scan=false,feedStatus='',sync=false,collecting=false
  const events=new Map()
  function queue(source,body){
    if(!body||events.size>=48)return
    events.set(source+':'+body,{source,body})
  }
  function restartObservers(){
    watcher?.close();watcher=null
    lastClipboard=undefined
    if(cfg.folder){
      try{
        watcher=fs.watch(cfg.folder,(type,name)=>{
          if(name&&!/^[.~]|\.tmp$|token|password|secret|credential/i.test(name)){
            queue('file',name+' · '+(type==='rename'?'新增、移动或删除':'修改'))
            if(name==='build.done')queue('build','构建完成')
          }
        })
        watcher.on('error',()=>{watcher?.close();watcher=null})
      }catch{}
    }
    if(!cfg.browser){server?.close();server=null;browserError=''}
    if(cfg.browser&&!server){
      server=http.createServer((req,res)=>{
        const origin=req.headers.origin||''
        if(req.headers.host!=='127.0.0.1:19449'||!/^chrome-extension:\/\/[a-p]{32}$/.test(origin)||req.url!=='/page'){
          res.writeHead(403).end();return
        }
        if(req.method==='OPTIONS'){
          res.writeHead(204,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Content-Type, X-Jarvis','Access-Control-Allow-Methods':'POST'}).end();return
        }
        if(req.method!=='POST'||!cfg.browser||!cfg.browserKey||req.headers['x-jarvis']!==cfg.browserKey){res.writeHead(403).end();return}
        let data=''
        req.on('data',buf=>{data+=buf;if(data.length>6000)req.destroy()})
        req.on('end',()=>{
          try{
            const page=JSON.parse(data),u=new URL(page.url)
            if(!cfg.browser||!['http:','https:'].includes(u.protocol))throw Error()
            queue('browser',[u.hostname,String(page.title).slice(0,100),String(page.selection||'').slice(0,260)].join(' '))
            res.writeHead(202,{'Access-Control-Allow-Origin':origin}).end()
          }catch{res.writeHead(400).end()}
        })
      })
      server.on('error',()=>{browserError='浏览器端口不可用';server=null})
      server.listen(19449,'127.0.0.1')
    }
  }
  async function fetchFeeds(){
    if(collecting||!cfg.feeds)return
    collecting=true
    try{
      const r=await python({op:'feeds',options:cfg.feeds})
      feedStatus=r.errors?.length?'暂不可用 · '+r.errors.join('、'):r.error||'已检查 '+r.count+' 条'
    }catch{feedStatus='连接失败'}finally{collecting=false}
  }
  let fetching=false,lastActivity='',recent=[],lastCheck=0
  async function activity(proposals){
    if(fetching)return
    fetching=true
    try{
      if(Date.now()-lastCheck>21000){
        lastCheck=Date.now()
        const grants=path.join(process.env.LOCALAPPDATA||app.getPath('userData'),'JarvisMesh','mobile-grants.json')
        recent=fs.existsSync(grants)&&fs.statSync(grants).size>4?(await python({op:'activity'})).jobs||[]:[]
      }
      const jobs=[...proposals.map(p=>({...p,name:'本机计划',state:'confirm',steps:[]})),...recent]
      const key=JSON.stringify(jobs),win=windowForEvents()
      if(key!==lastActivity&&win&&!win.isDestroyed()){win.webContents.send('jarvis:activity',jobs);lastActivity=key}
    }finally{fetching=false}
  }
  async function tick(){
    if(scan)return
    scan=true
    try{
      const idle=powerMonitor.getSystemIdleState(90)
      if(idle==='active'){
        if(wasIdle&&cfg.return)queue('return','重新使用电脑')
        if(cfg.clipboard&&cfg.apps?.trim()){
          const value=(await clipboard.readText()).trim()
          if(lastClipboard!==undefined&&value!==lastClipboard&&value.length<=400)queue('clipboard',value)
          lastClipboard=value
        }
      }
      wasIdle=idle==='idle'||idle==='locked'
      const e=Array.from(events.values()).slice(0,16)
      const state=await python({op:'tick',events:e,apps:idle==='active'?cfg.apps||'':''})
      if(state.error)return
      void activity(state.proposals||[]).catch(()=>{})
      for(const item of e)events.delete(item.source+':'+item.body)
      if(state.queue&&!sync){
        sync=true
        void python({op:'flush'}).catch(()=>{}).finally(()=>{sync=false})
      }
      const shown=[]
      for(const notice of state.alerts||[]){
        const win=windowForEvents()
        if(win&&!win.isDestroyed())win.webContents.send('jarvis:notice',notice)
        if(Notification.isSupported()){
          const n=new Notification({title:'Jarvis · 到期提醒',body:idle==='locked'?'解锁后查看提醒':notice.body.slice(0,120),silent:!!cfg.silent})
          n.on('click',()=>{if(win&&!win.isDestroyed()){win.show();win.focus()}})
          n.show()
          shown.push(notice.id)
        }else if(win&&!win.isDestroyed())shown.push(notice.id)
      }
      if(shown.length)await python({op:'ack',ids:shown})
    }finally{scan=false}
  }
  const notify=()=>void tick().catch(()=>{})
  restartObservers()
  const timer=setInterval(notify,12000)
  const feeds=setInterval(()=>void fetchFeeds(),1800000)
  setTimeout(notify,2300)
  if(cfg.feeds)setTimeout(()=>void fetchFeeds(),18000)
  app.once('before-quit',()=>{clearInterval(timer);clearInterval(feeds);watcher?.close();server?.close()})
  return async input=>{
    const owner=windowForEvents()
    const m=input.request||{}
    if(m.op==='sources'){
      let folder=cfg.folder
      if(m.pick){
        const pick=await dialog.showOpenDialog(owner,{title:'仅记录本层文件名变化',properties:['openDirectory']})
        if(pick.canceled)return {cancelled:true}
        folder=pick.filePaths[0]
      }
      if(m.remove)folder=''
      const browser=m.browser===true
      cfg={folder,browser,browserKey:browser?(cfg.browserKey||crypto.randomBytes(18).toString('hex')):'',
        apps:String(m.apps||'').slice(0,400),clipboard:m.clipboard===true,return:m.return===true,silent:m.silent===true,feeds:cfg.feeds}
      events.clear();lastClipboard=undefined
      save();restartObservers()
    }else if(m.op==='feeds'){
      cfg.feeds={}
      for(const key of ['github','weather','rss','paper','mail']){
        if(m.options?.[key])cfg.feeds[key]=key==='mail'?true:String(m.options[key]).slice(0,500)
      }
      save();await fetchFeeds()
    }else if(m.op==='index'){
      const r=await dialog.showOpenDialog(owner,{title:'本机 OCR 与语义索引',properties:['openFile'],
        filters:[{name:'资料',extensions:['pdf','docx','txt','md','csv','png','jpg','jpeg','webp','bmp']}]})
      if(r.canceled)return {cancelled:true}
      const info=await python({file:r.filePaths[0]},'knowledge')
      if(info.error)return info
    }else if(m.op==='semantic'){
      return python({q:String(m.q||'').slice(0,180)},'knowledge')
    }else if(m.op==='screen'){
      const ask=await dialog.showMessageBox(owner,{message:'仅识别主屏当前画面一次？',detail:'在本机 OCR，原图不落盘。确认后有 3 秒切换窗口，识别结果需预览后手动保存。',buttons:['取消','识别一次'],cancelId:0,defaultId:0})
      if(ask.response!==1)return {cancelled:true}
      await new Promise(ok=>setTimeout(ok,3000))
      if(powerMonitor.getSystemIdleState(90)==='locked')return {error:'屏幕已锁定'}
      const display=platform.screen.getPrimaryDisplay()
      const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:1600,height:1200}})
      const source=sources.find(x=>x.display_id===String(display.id))||(sources.length===1?sources[0]:null)
      if(!source)return {error:'无法读取主屏'}
      return python({pixels:source.thumbnail.toPNG().toString('base64')},'knowledge')
    }else if(!['list','add','pause','resume','cancel','clear','event','relay','settings','removeDoc'].includes(m.op)){
      return {error:'请求不支持'}
    }
    if(m.op==='clear')events.clear()
    const r=await python(['index','sources','feeds'].includes(m.op)?{op:'list'}:{...m,device:input.device})
    return {...r,options:{...cfg,folder:cfg.folder?path.basename(cfg.folder):'',watching:!!watcher,browserError,feedStatus}}
  }
}
