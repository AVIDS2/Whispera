// 512 samples at 16 kHz = 32 ms. The server reassembles Silero windows.
class PcmCapture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frame = new Int16Array(512)
    this.offset = 0
  }
  process(inputs) {
    const input = inputs[0]?.[0]
    if (!input) return true
    for (const sample of input) {
      const value = Math.max(-1, Math.min(1, sample))
      this.frame[this.offset++] = value * (value < 0 ? 32768 : 32767)
      if (this.offset === this.frame.length) {
        const buffer = this.frame.buffer
        this.port.postMessage(buffer, [buffer])
        this.frame = new Int16Array(512)
        this.offset = 0
      }
    }
    return true
  }
}
registerProcessor("pcm-capture", PcmCapture)
