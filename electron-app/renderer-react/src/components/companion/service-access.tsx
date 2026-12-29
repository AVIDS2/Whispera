import { useState } from "react"
import { Check, ChevronDown, LockKeyhole, RefreshCw, ShieldCheck } from "lucide-react"

export type ServiceGrant={site:string;alias:string;unit:string;level:number;locked:number;seen:number}
export const serviceTitle=(key:string)=>({metrics:"系统资源采样",accelerator:"图片分类与 ROS 自检"} as Record<string,string>)[key]??key
const levels=["仅查看","允许启停","故障恢复"]
const descriptions=["只读。保存后，待执行的操作和巡检会取消。","可申请启动、停止和重启，每次需核对确认。","包含启停权限。另行开启巡检后，连续两次失败时可自动重启。"]

export function ServiceAccess({grants,site,busy,desktop,refresh,save,canRefresh}:{
  grants:ServiceGrant[];site:string;busy:boolean;desktop:boolean;canRefresh:boolean
  refresh:()=>void;save:(fields:Record<string,unknown>)=>void
}){
  const [draft,setDraft]=useState<{alias:string;level:number;locked:boolean;original:number;unit:string}>()
  return <section className="svc-access" aria-label="服务权限">
    <header><ShieldCheck/><strong>服务权限</strong>
      <button disabled={busy||!canRefresh} onClick={refresh}><RefreshCw/>刷新列表</button>
    </header>
    <p>仅对当前配对生效。{grants.length?"新服务默认只读。":"刷新后选择允许管理的服务。"}</p>
    {!canRefresh&&<p>请先启用系统诊断插件。</p>}
    {grants.map(g=>{
      const editing=(desktop||!g.locked)&&draft?.alias===g.alias&&draft.unit===g.unit&&draft.original===g.level
      const locked=!desktop&&!!g.locked
      const stale=Date.now()/1000-g.seen>600
      return <div className="svc-entry" key={g.alias}>
        <button className="svc-header" aria-expanded={editing} disabled={locked||busy}
          onClick={()=>setDraft(editing?undefined:{alias:g.alias,level:g.level,locked:!!g.locked,original:g.level,unit:g.unit})}>
          <span>{serviceTitle(g.alias)}<small>{g.unit}</small></span>
          <b>{levels[g.level]}</b>{locked?<LockKeyhole aria-label="仅电脑可更改"/>:<ChevronDown/>}
        </button>
        {locked&&<small>此项由配对电脑锁定</small>}
        {editing&&draft&&<div className="svc-edit">
          <div className="svc-levels">{levels.map((title,i)=><button key={title} aria-pressed={draft.level===i}
            disabled={busy||i>g.level&&stale} onClick={()=>setDraft({...draft,level:i})}>{title}</button>)}</div>
          <p>{descriptions[draft.level]}</p>
          {stale&&<p>列表已过期，请刷新后再提高权限。</p>}
          {desktop&&<label><input type="checkbox" checked={draft.locked} onChange={e=>setDraft({...draft,locked:e.target.checked})}/>仅允许电脑修改此项</label>}
          <footer><button disabled={busy} onClick={()=>setDraft(undefined)}>取消</button>
            <button className="svc-save" disabled={busy||draft.level===g.level&&draft.locked===!!g.locked||draft.level>g.level&&stale}
              onClick={()=>{save({site,alias:g.alias,unit:g.unit,level:draft.level,previous:g.level,...(desktop?{locked:draft.locked}:{})});setDraft(undefined)}}>
              <Check/>保存权限</button></footer>
        </div>}
      </div>
    })}
  </section>
}
