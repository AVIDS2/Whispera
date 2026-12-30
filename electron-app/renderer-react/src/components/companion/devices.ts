import type { Center } from "./task-center"
import type { MeshInfo } from "@/lib/realtime-store"
import { Monitor, Smartphone, Server, Cpu } from "lucide-react"

export const siteNames: Record<string,string> = {phone:"手机",pc:"电脑",x3:"开发板",vps:"服务器"}
export const knownSites = (center?: Center) => {
  if (!center) return []
  // Older services only report live connections. Their plugin catalog includes
  // every supported device, even when one has never been paired.
  return Array.from(new Set(center.terminals ?? [
    ...center.online,...(center.flow?.nodes??[]),...(center.edge?["x3"]:[])
  ])).filter(id=>Object.prototype.hasOwnProperty.call(siteNames,id))
}
const cards = [
  ["worker","pc",Monitor],["phone","phone",Smartphone],
  ["hub","x3",Cpu],["witness","vps",Server]
] as const
export function deviceCards(info:MeshInfo|null,center?:Center) {
  const sites=knownSites(center)
  const roles=info&&!info.offline?info.roles:[]
  return cards.filter(([role,id])=>id==="pc"||roles.includes(role)||sites.includes(id))
    .map(([role,id,Icon])=>({id,label:siteNames[id],Icon,
      online:id==="pc"||roles.includes(role)||!!center?.online.includes(id)}))
}
