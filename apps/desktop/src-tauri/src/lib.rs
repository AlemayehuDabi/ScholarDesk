//! ScholarDesk desktop shell: spawns and supervises the Python backend (the "engine"), hands the UI its
//! URL + per-launch token, and provides native dialogs. All heavy logic lives in the backend.

use scholardesk_core::{generate_token, parse_ready_line, BackendInfo, RestartPolicy};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{Manager, State};
use tauri_plugin_shell::{process::CommandEvent, ShellExt};
use tokio::sync::watch;

struct Backend {
    rx: watch::Receiver<Option<BackendInfo>>,
    child: Arc<Mutex<Option<tauri_plugin_shell::process::CommandChild>>>,
}

/// The UI calls this once at startup; it resolves when the backend printed its READY line.
#[tauri::command]
async fn backend_info(state: State<'_, Backend>) -> Result<BackendInfo, String> {
    let mut rx = state.rx.clone();
    let wait = async {
        loop {
            if let Some(info) = rx.borrow().clone() {
                return Some(info);
            }
            if rx.changed().await.is_err() {
                return None;
            }
        }
    };
    match tokio::time::timeout(std::time::Duration::from_secs(90), wait).await {
        Ok(Some(info)) => Ok(info),
        _ => Err("The ScholarDesk engine did not start".into()),
    }
}

/// The engine is a folder, the launcher and its `_internal` libraries, so it ships whole as a bundled resource.
/// (`externalBin` carries one file, and the launcher cannot start on its own.)
fn engine_path(app: &tauri::AppHandle) -> Option<PathBuf> {
    let name = if cfg!(windows) { "scholardesk-backend.exe" } else { "scholardesk-backend" };
    app.path().resource_dir().ok().map(|dir| dir.join("engine").join(name))
}

fn spawn_backend(app: tauri::AppHandle, token: String, tx: watch::Sender<Option<BackendInfo>>, child_slot: Arc<Mutex<Option<tauri_plugin_shell::process::CommandChild>>>) {
    tauri::async_runtime::spawn(async move {
        let policy = RestartPolicy::default();
        let mut attempt = 0u32;
        loop {
            let data_dir = app.path().app_data_dir().ok();
            let Some(engine) = engine_path(&app) else { return };
            let mut cmd = app.shell().command(engine).env("SCHOLARDESK_TOKEN", &token);
            if let Some(d) = data_dir {
                cmd = cmd.args(["--data-dir", &d.to_string_lossy()]);
            }
            let Ok((mut rx, child)) = cmd.spawn() else { return };
            *child_slot.lock().unwrap() = Some(child);
            while let Some(event) = rx.recv().await {
                match event {
                    CommandEvent::Stdout(line) => {
                        if let Some(info) = parse_ready_line(&String::from_utf8_lossy(&line), &token) {
                            attempt = 0;
                            let _ = tx.send(Some(info));
                        }
                    }
                    CommandEvent::Terminated(_) | CommandEvent::Error(_) => break,
                    _ => {}
                }
            }
            // The sidecar exited. The old URL is invalid; restart with backoff, then give up.
            let _ = tx.send(None);
            match policy.delay(attempt) {
                Some(d) => {
                    attempt += 1;
                    tokio::time::sleep(d).await;
                }
                None => return,
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let (tx, rx) = watch::channel(None);
            let child = Arc::new(Mutex::new(None));
            // Dev escape hatch: point at an already-running backend (see scripts/dev-backend.sh).
            if let Ok(url) = std::env::var("SCHOLARDESK_BACKEND_URL") {
                let token = std::env::var("SCHOLARDESK_TOKEN").unwrap_or_default();
                let _ = tx.send(Some(BackendInfo { base_url: url, token }));
            } else {
                spawn_backend(app.handle().clone(), generate_token(), tx, child.clone());
            }
            app.manage(Backend { rx, child });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![backend_info])
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                if let Some(b) = window.try_state::<Backend>() {
                    if let Some(child) = b.child.lock().unwrap().take() {
                        let _ = child.kill();
                    }
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running ScholarDesk");
}
