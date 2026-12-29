// Keep the same conversation and stop events when no voice engine is installed.
function textStream(base, emit) {
  let active,settling=Promise.resolve()
  return async function handle(m) {
    const request_id=m?.request_id
    if (typeof request_id!=="string" || request_id.length>160) return
    const send=(type,extra={})=>emit({type,request_id,...extra})
    if (m.type==="interrupt"){
      if(active?.id===request_id){
        const {controller,session}=active
        active=null
        controller.abort()
        const route=base+"/v1/sessions/"+encodeURIComponent(session)
        settling=(async()=>{
          const signal=AbortSignal.timeout(3000)
          await fetch(route+"/abort",{method:"POST",signal})
          while(!signal.aborted){
            const res=await fetch(route+"/state",{signal})
            if(!res.ok||!(await res.json()).running)return
            await new Promise(resolve=>setTimeout(resolve,60))
          }
        })().catch(()=>{})
        await settling
      }
      send("interrupt.ack")
      return
    }
    if(m.type!=="text.input" || typeof m.text!=="string" || !m.text.trim() ||
       !/^jarvis-[\w.-]+$/.test(m.session_id) || active){
      send("assistant.error",{code:"upstream",message:"会话暂时不可用，请稍后重试。"})
      return
    }
    const controller=new AbortController()
    const turn={id:request_id,controller,session:m.session_id}
    active=turn
    send("assistant.started")
    try{
      await settling
      if(active!==turn)return
      const res=await fetch(base+"/v1/chat/completions",{
        method:"POST",headers:{"Content-Type":"application/json"},signal:controller.signal,
        body:JSON.stringify({stream:true,session_id:m.session_id,messages:[{role:"user",content:m.text}]})
      })
      if(!res.ok)throw Error()
      const decoder=new TextDecoder()
      let buffer="",received=false
      for await(const chunk of res.body){
        if(active!==turn)return
        buffer+=decoder.decode(chunk,{stream:true})
        const lines=buffer.split("\n")
        buffer=lines.pop()
        for(const line of lines){
          if(!line.startsWith("data:"))continue
          const raw=line.slice(5).trim()
          if(raw==="[DONE]"){
            if(!received)throw Error()
            send("assistant.completed")
            return
          }
          const part=JSON.parse(raw)
          if(part.error)throw Error()
          const text=part.choices?.[0]?.delta?.content
          if(text){received=true;send("assistant.delta",{text})}
          if(part.type==="visual.state")send("visual.state",{...part,assistant_request_id:request_id})
        }
      }
      throw Error()
    }catch{
      if(active===turn)send("assistant.error",{code:"upstream",message:"文字服务暂时不可用，请检查模型连接或重试。"})
    }finally{
      if(active===turn)active=null
    }
  }
}
module.exports={textStream}
