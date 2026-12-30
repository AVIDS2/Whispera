// Keep audio clocks independent of visual work. A live voice WebSocket must
// never be throttled just because the window is in the tray.
function configure(app) {
  if (!app.commandLine.hasSwitch("js-flags"))
    app.commandLine.appendSwitch("js-flags", "--optimize-for-size")
}
function attach(win, mayThrottle = () => true, park = null, afterMs = 120000) {
  const page = win.webContents
  let sleeping = false
  let timer, epoch = 0
  function disarm() {
    epoch++
    clearTimeout(timer)
  }
  function schedule() {
    disarm()
    if (!park) return
    const stamp = epoch
    const safe = () => stamp === epoch && sleeping && !win.isDestroyed() &&
      !win.isVisible() && !win.isMinimized() && !page.isDestroyed() &&
      !page.isCurrentlyAudible() && !page.isDevToolsOpened()
    timer = setTimeout(async () => {
      if (!safe()) return
      try {
        const empty = await page.executeJavaScript(
          '!!document.querySelector(\'.companion-shell[data-parkable="yes"]\') && !document.querySelector(\'dialog[open],[role="dialog"]\')')
        if (empty && safe()) park()
      } catch { /* Never discard an unreadable renderer. */ }
    }, afterMs)
  }
  function update(hidden) {
    if (page.isDestroyed()) return
    if (sleeping !== hidden) {
      sleeping = hidden
      page.send("resident:visuals", !hidden)
    }
    page.setBackgroundThrottling(hidden && mayThrottle() && !page.isCurrentlyAudible())
  }
  win.on("hide", () => { update(true); schedule() })
  win.on("minimize", () => update(true))
  win.on("show", () => { disarm(); update(false) })
  win.on("restore", () => { disarm(); update(false) })
  win.on("closed", disarm)
  page.on("audio-state-changed", () => update(sleeping))
  return () => update(sleeping)
}
module.exports = { configure, attach }
