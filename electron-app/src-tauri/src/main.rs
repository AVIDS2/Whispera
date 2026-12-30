#![windows_subsystem = "windows"]
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    process::{Command, Stdio},
    sync::mpsc::{channel, Sender},
    time::Duration,
};
use tauri::{
    menu::MenuBuilder,
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};
struct Pipe(Sender<Value>);
#[derive(Default)]
struct Bounds(std::sync::Mutex<Option<(f64, f64, bool)>>);
#[repr(C)]
struct LastInput {
    size: u32,
    tick: u32,
}
#[link(name = "user32")]
extern "system" {
    fn GetLastInputInfo(li: *mut LastInput) -> i32;
    fn OpenInputDesktop(flags: u32, inherit: i32, access: u32) -> isize;
    fn CloseDesktop(h: isize) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn GetTickCount() -> u32;
}
fn idle() -> &'static str {
    unsafe {
        let desktop = OpenInputDesktop(0, 0, 0x0100);
        if desktop == 0 {
            return "locked";
        }
        CloseDesktop(desktop);
        let mut input = LastInput { size: 8, tick: 0 };
        if GetLastInputInfo(&mut input) == 0 || GetTickCount().wrapping_sub(input.tick) > 90000 {
            "idle"
        } else {
            "active"
        }
    }
}
fn trusted(w: &WebviewWindow) -> bool {
    w.label() == "main"
        && w.url()
            .map(|u| u.origin().ascii_serialization() == "http://tauri.localhost")
            .unwrap_or(false)
}
#[tauri::command]
fn dispatch(
    window: WebviewWindow,
    pipe: tauri::State<'_, Pipe>,
    id: String,
    channel: String,
    args: Vec<Value>,
) -> Result<(), String> {
    if !trusted(&window) || id.len() > 64 || channel.len() > 64 || channel.starts_with("_") {
        return Err("invalid origin".into());
    }
    #[cfg(feature = "smoke")]
    if channel == "smoke" {
        let dir = std::path::PathBuf::from(std::env::var_os("QILO_TEST_PROFILE").unwrap());
        std::fs::write(dir.join("smoke.json"), serde_json::to_vec(&args).unwrap()).unwrap();
        if id == "done" {
            window.app_handle().exit(0)
        }
        return Ok(());
    }
    pipe.0
        .send(json!({"id":id,"channel":channel,"args":args}))
        .map_err(|_| "本机服务已断开".into())
}
fn hide(win: &WebviewWindow) {
    let _ = win.emit("qilo-visibility", false);
    let _ = win.hide();
}
#[tauri::command]
fn window_action(window: WebviewWindow, op: String) -> Result<bool, String> {
    if !trusted(&window) {
        return Err("invalid origin".into());
    }
    let res = match op.as_str() {
        "window:minimize" => window.minimize(),
        "window:is-maximized" => return window.is_maximized().map_err(|e| e.to_string()),
        "window:toggle-maximize" => {
            if window.is_maximized().unwrap_or(false) {
                window.unmaximize()
            } else {
                window.maximize()
            }
        }
        "window:close" | "app:hide-window" => {
            hide(&window);
            return Ok(true);
        }
        "drag" => window.start_dragging(),
        "park"
            if !window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(true) =>
        {
            if let (Ok(size), Ok(scale)) = (window.inner_size(), window.scale_factor()) {
                *window.state::<Bounds>().0.lock().unwrap() = Some((
                    size.width as f64 / scale,
                    size.height as f64 / scale,
                    window.is_maximized().unwrap_or(false),
                ));
            }
            #[cfg(feature = "smoke")]
            {
                let app = window.app_handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(6));
                    if app.get_webview_window("main").is_none() {
                        let _ = show(&app);
                    }
                });
            }
            return window.destroy().map(|_| true).map_err(|e| e.to_string());
        }
        _ => return Ok(false),
    };
    res.map_err(|e| e.to_string())?;
    Ok(window.is_maximized().unwrap_or(false))
}
fn show(app: &AppHandle) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window("main") {
        w.unminimize()?;
        w.show()?;
        w.set_focus()?;
        w.emit("qilo-visibility", true)?;
        return Ok(());
    }
    let seed = std::fs::read_to_string("../../jarvis/runtime/desktop-ui.json")
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .unwrap_or(json!({}));
    let script = include_str!("host.js")
        .replace(
            "// PRELOAD",
            &include_str!("../../preload.js").replace(
                "const { contextBridge, ipcRenderer } = require(\"electron\");",
                "",
            ),
        )
        .replace("__SEED__", &seed.to_string());
    let (width, height, maximized) = app
        .state::<Bounds>()
        .0
        .lock()
        .unwrap()
        .take()
        .unwrap_or((1440., 920., false));
    #[allow(unused_mut)]
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("栖络 Qilo")
        .inner_size(width, height)
        .maximized(maximized)
        .min_inner_size(820., 560.)
        .decorations(false)
        .center()
        .additional_browser_args("--disable-features=msWebOOUI,msPdfOOUI --disable-gpu --js-flags=\"--optimize-for-size --max-semi-space-size=2\" --disable-extensions --disable-background-networking")
        .initialization_script(&script)
        .on_navigation(|url| url.origin().ascii_serialization() == "http://tauri.localhost")
        .on_new_window(|_, _| tauri::webview::NewWindowResponse::Deny);
    #[cfg(feature = "smoke")]
    {
        let dir = std::env::var_os("QILO_TEST_PROFILE").expect("isolated profile required");
        builder = builder
            .data_directory(dir.into())
            .visible(std::env::var_os("QILO_BENCH").is_some())
            .initialization_script(include_str!("smoke.js"));
    }
    let w = builder.build()?;
    let handle = app.clone();
    w.on_window_event(move |ev| match ev {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            if let Some(window) = handle.get_webview_window("main") {
                hide(&window);
            }
        }
        WindowEvent::Destroyed => {
            let _ = handle.state::<Pipe>().0.send(json!({"channel":"_unload"}));
        }
        _ => {}
    });
    Ok(())
}
fn host(app: &AppHandle) -> std::io::Result<()> {
    let mut child = Command::new(std::env::var_os("QILO_NODE").unwrap_or("node".into()))
        .args(["--optimize-for-size", "--max-semi-space-size=2", "native-host.cjs"])
        .env("QILO_NATIVE", "1")
        .creation_flags(0x08000000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()?;
    let mut input = child.stdin.take().unwrap();
    let output = BufReader::new(child.stdout.take().unwrap());
    let (tx, rx) = channel::<Value>();
    app.manage(Pipe(tx.clone()));
    std::thread::spawn(move || {
        for msg in rx {
            if writeln!(input, "{}", msg).is_err() {
                break;
            }
        }
    });
    let a = app.clone();
    std::thread::spawn(move || {
        for line in output.lines().map_while(Result::ok) {
            if let Ok(data) = serde_json::from_str::<Value>(&line) {
                if data["event"] == "_show" {
                    let _ = show(&a);
                } else if let Some(w) = a.get_webview_window("main") {
                    let _ = w.emit("qilo-message", data);
                }
            }
        }
        let _ = child.wait();
        a.exit(1);
    });
    let a = app.clone();
    std::thread::spawn(move || {
        let mut last = None;
        let mut tick = 0;
        loop {
            if tick % 50 == 0 && tx.send(json!({"channel":"_idle","value":idle()})).is_err() {
                break;
            }
            let visible = a
                .get_webview_window("main")
                .filter(|w| w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(true));
            if let Some(w) = visible {
                if let (Ok(p), Ok(pos), Ok(size), Ok(scale)) = (
                    w.cursor_position(),
                    w.inner_position(),
                    w.inner_size(),
                    w.scale_factor(),
                ) {
                    if last != Some((p, pos)) {
                        last = Some((p, pos));
                        let x = p.x - pos.x as f64;
                        let y = p.y - pos.y as f64;
                        if x < 0.
                            || y < 60. * scale
                            || x >= size.width as f64
                            || y >= size.height as f64
                        {
                            let _=w.emit("qilo-message",json!({"event":"character:pointer","value":{"x":x/scale,"y":y/scale}}));
                        }
                    }
                }
                tick += 1;
                std::thread::sleep(Duration::from_millis(40));
            } else {
                last = None;
                tick = 0;
                std::thread::sleep(Duration::from_millis(1000))
            }
        }
    });
    Ok(())
}
fn reopen(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let _ = show(&app);
    });
}
fn main() {
    // Never resolve the privileged Node host relative to a shortcut's working directory.
    let exe = std::env::current_exe().expect("desktop path");
    let bin = exe.parent().expect("desktop folder");
    let root = if bin.ends_with("runtime") {
        bin.join("../../whispera/electron-app")
    } else {
        bin.join("../../..")
    };
    if !root.join("native-host.cjs").is_file() {
        return;
    }
    std::env::set_current_dir(&root).expect("desktop host folder");
    let app = tauri::Builder::default()
        .manage(Bounds::default())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            reopen(app);
        }))
        .invoke_handler(tauri::generate_handler![dispatch, window_action])
        .setup(|app| {
            host(app.handle())?;
            let menu = MenuBuilder::new(app)
                .text("show", "打开栖络")
                .separator()
                .text("quit", "退出")
                .build()?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("栖络 Qilo")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id().as_ref() {
                    "show" => {
                        reopen(app);
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|t, e| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = e
                    {
                        reopen(t.app_handle());
                    }
                })
                .build(app)?;
            show(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("Qilo startup failed");
    app.run(|app, event| match event {
        RunEvent::ExitRequested {
            code: None, api, ..
        } => api.prevent_exit(),
        RunEvent::Exit => {
            let _ = app.state::<Pipe>().0.send(json!({"channel":"_quit"}));
        }
        _ => {}
    });
}
