import { useEffect, useState } from "react"
import { Volume1, Volume2, VolumeX } from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { realtimeStore, useRealtimeStore } from "@/lib/realtime-store"

export function VolumeControl() {
  const { volume } = useRealtimeStore()
  const [saved, setSaved] = useState(.8)
  const percent = Math.round(volume * 100)
  const label = percent ? "静音播报" : "恢复播报"
  return <div className="voice-volume">
    <button aria-label={label} title={label} onClick={() => {
      if (volume) setSaved(volume)
      realtimeStore.setVolume(volume ? 0 : saved)
    }}>{!percent ? <VolumeX/> : percent < 50 ? <Volume1/> : <Volume2/>}</button>
    <input type="range" aria-label="播报音量" min="0" max="100" step="1" value={percent}
      style={{ background: "linear-gradient(to right, currentColor " + percent + "%, var(--track) " + percent + "%)" }}
      onChange={event => realtimeStore.setVolume(Number(event.target.value)/100)} />
    <output>{percent}%</output>
  </div>
}

export function AudioControls() {
  const { microphoneId, micReady, connection } = useRealtimeStore()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [changing, setChanging] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    const media = navigator.mediaDevices
    if (!media?.enumerateDevices) return
    let active = true
    const refresh = async () => {
      const all = await media.enumerateDevices().catch(() => [])
      if (active) setDevices(all.filter(d => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default"))
    }
    void refresh()
    media.addEventListener("devicechange", refresh)
    return () => { active = false; media.removeEventListener("devicechange", refresh) }
  }, [micReady])
  const current = devices.find(d => d.deviceId === microphoneId)
  const change = async (id: string | null) => {
    if (!id) return
    setChanging(true)
    setError("")
    try { await realtimeStore.selectMicrophone(id === "default" ? "" : id) }
    catch { setError("未能切换麦克风，请检查设备和系统权限。") }
    finally { setChanging(false) }
  }
  return <>
    <h3>声音设备</h3>
    <div className="option-group">
      <div className="option-row">麦克风
        <Select value={microphoneId || "default"} onValueChange={change} disabled={changing || connection === "connecting"}>
          <SelectTrigger size="sm" aria-label="麦克风设备">
            <SelectValue className="truncate">{microphoneId ? current?.label || "指定麦克风" : "跟随系统"}</SelectValue>
          </SelectTrigger>
          <SelectContent><SelectItem value="default">跟随系统</SelectItem>
            {devices.map((d,i) => <SelectItem key={d.deviceId} value={d.deviceId}>{d.label || "麦克风 " + (i+1)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="option-row">播报音量<VolumeControl/></div>
    </div>
    {error && <p role="alert" className="pane-note">{error}</p>}
    {!micReady && !devices.length && <p className="pane-note">开启语音后可选择已授权的麦克风。</p>}
  </>
}
