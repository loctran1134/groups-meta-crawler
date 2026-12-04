#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

static SCANNING: AtomicBool = AtomicBool::new(false);
static DATABASE_START: Mutex<()> = Mutex::new(());
static FACEBOOK_SEND: Mutex<()> = Mutex::new(());

struct ActiveScan;

impl Drop for ActiveScan {
    fn drop(&mut self) {
        SCANNING.store(false, Ordering::Release);
    }
}

fn scan_worker() -> Result<Command, String> {
    let sidecar = std::env::current_exe()
        .map_err(|_| "Không tìm thấy thư mục ứng dụng.")?
        .with_file_name("groups-worker.exe");
    if sidecar.is_file() {
        return Ok(Command::new(sidecar));
    }

    let desktop = Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or("Không tìm thấy thư mục dự án.")?;
    let python = desktop.join("../.venv/Scripts/python.exe");
    let script = desktop.join("worker.py");
    if !python.is_file() || !script.is_file() {
        return Err("Không tìm thấy groups-worker.exe.".into());
    }
    let mut command = Command::new(python);
    command.arg(script);
    Ok(command)
}

fn database_connection(app: &AppHandle) -> Result<String, String> {
    if let Ok(url) = std::env::var("GROUPS_DATABASE_URL") {
        if !url.trim().is_empty() {
            return Ok(url);
        }
    }
    let local = app
        .path()
        .app_local_data_dir()
        .map_err(|_| "Không tìm thấy thư mục lưu lịch sử.")?;
    let connection = std::fs::read_to_string(local.join("postgres.conf"))
        .map_err(|_| "Cần cấu hình PostgreSQL để lưu lịch sử.")?;
    if connection.trim().is_empty() {
        return Err("Cấu hình PostgreSQL đang trống.".into());
    }

    if let Ok(bin) = std::fs::read_to_string(local.join("postgres-bin.conf")) {
        let _start = DATABASE_START
            .lock()
            .map_err(|_| "Không mở được PostgreSQL cục bộ.")?;
        let pg_ctl = Path::new(bin.trim()).join("pg_ctl.exe");
        let data = local.join("postgres");
        let command = |action: &str| {
            let mut cmd = Command::new(&pg_ctl);
            cmd.creation_flags(0x08000000)
                .arg("-D")
                .arg(&data)
                .arg(action)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            cmd
        };
        let status = command("status")
            .status()
            .map_err(|_| "Không tìm thấy PostgreSQL cục bộ.")?;
        if !status.success()
            && !command("start")
                .args(["-w", "-t", "15", "-l"])
                .arg(local.join("postgres.log"))
                .status()
                .is_ok_and(|status| status.success())
        {
            return Err("Không khởi động được PostgreSQL cục bộ.".into());
        }
    }
    Ok(connection.trim().to_owned())
}

fn run_worker(
    input: Value,
    mut on_event: impl FnMut(Value) -> Result<(), String>,
) -> Result<(), String> {
    let mut child = scan_worker()?
        .creation_flags(0x08000000)
        .env("PYTHONUTF8", "1")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| "Không mở được crawler.")?;

    let result: Result<(), String> = (|| {
        child
            .stdin
            .take()
            .ok_or("Không mở được đầu vào crawler.")?
            .write_all(input.to_string().as_bytes())
            .map_err(|_| "Không gửi được yêu cầu quét.")?;

        let stdout = child.stdout.take().ok_or("Không đọc được crawler.")?;
        let mut finished = false;
        for line in BufReader::new(stdout).lines() {
            let line = line.map_err(|_| "Mất kết nối với crawler.")?;
            let event: Value =
                serde_json::from_str(&line).map_err(|_| "Phản hồi crawler không hợp lệ.")?;
            match event["kind"].as_str() {
                Some("done" | "error") => finished = true,
                _ => {}
            }
            on_event(event)?;
        }
        if !finished {
            return Err("Crawler đã dừng trước khi hoàn tất.".into());
        }
        Ok(())
    })();

    if result.is_err() {
        let _ = child.kill();
    }
    let status = child
        .wait()
        .map_err(|_| "Không đọc được trạng thái crawler.")?;
    result?;
    if !status.success() {
        return Err("Crawler đã thoát bất thường.".into());
    }
    Ok(())
}

#[tauri::command]
async fn scan(
    app: AppHandle,
    groups: String,
    cookie: String,
    token: String,
    tracked: Option<Vec<Value>>,
    updates: Channel<Value>,
) -> Result<(), String> {
    if SCANNING.swap(true, Ordering::AcqRel) {
        return Err("Đang có một lần quét.".into());
    }
    let guard = ActiveScan;
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        let database = database_connection(&app)?;
        run_worker(
            json!({
                "groups": groups, "cookie": cookie, "token": token,
                "tracked": tracked.unwrap_or_default(), "database": database,
            }),
            |event| updates.send(event).map_err(|_| "Giao diện đã đóng.".into()),
        )
    })
    .await
    .map_err(|_| "Tác vụ quét bị gián đoạn.")?
}

#[tauri::command]
async fn read_history(
    app: AppHandle,
    action: String,
    post_id: Option<String>,
    comment_ids: Option<Vec<String>>,
) -> Result<Value, String> {
    if !matches!(action.as_str(), "history" | "get_post" | "mark_seen") {
        return Err("Thao tác lịch sử không hợp lệ.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let database = database_connection(&app)?;
        worker_response(json!({
            "action": action, "post_id": post_id,
            "comment_ids": comment_ids.unwrap_or_default(), "database": database,
        }))
    })
    .await
    .map_err(|_| "Tác vụ đọc lịch sử bị gián đoạn.")?
}

fn worker_response(input: Value) -> Result<Value, String> {
    let mut payload = Value::Null;
    run_worker(input, |event| {
        if event["kind"] == "error" {
            return Err(event["message"]
                .as_str()
                .unwrap_or("Không hoàn tất được yêu cầu.")
                .to_owned());
        }
        if event["kind"] == "done" {
            payload = event;
        }
        Ok(())
    })?;
    Ok(payload)
}

#[tauri::command]
async fn draft_reply(
    app: AppHandle,
    post_id: String,
    comment_id: Option<String>,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let database = database_connection(&app)?;
        worker_response(json!({
            "action": "draft_reply", "post_id": post_id, "comment_id": comment_id, "database": database,
        }))
    })
    .await
    .map_err(|_| "Tác vụ soạn phản hồi bị gián đoạn.")?
}

#[tauri::command]
async fn knowledge(
    app: AppHandle,
    action: String,
    title: Option<String>,
    text: Option<String>,
) -> Result<Value, String> {
    if !matches!(
        action.as_str(),
        "knowledge_list" | "knowledge_import" | "knowledge_search"
    ) {
        return Err("Thao tác tri thức không hợp lệ.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let database = database_connection(&app)?;
        worker_response(
            json!({ "action": action, "title": title, "text": text, "database": database }),
        )
    })
    .await
    .map_err(|_| "Tác vụ tri thức bị gián đoạn.")?
}

fn facebook_profile(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|path| path.join("facebook-replies"))
        .map_err(|_| "Không tìm thấy hồ sơ Chrome của Groups.".into())
}

#[tauri::command]
fn connect_facebook(app: AppHandle) -> Result<(), String> {
    let chrome = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .iter()
        .filter_map(std::env::var_os)
        .map(|folder| PathBuf::from(folder).join("Google/Chrome/Application/chrome.exe"))
        .find(|path| path.is_file())
        .ok_or("Không tìm thấy Google Chrome.")?;
    let mut profile = std::ffi::OsString::from("--user-data-dir=");
    profile.push(facebook_profile(&app)?);
    Command::new(chrome)
        .arg(profile)
        .args(["--no-first-run", "https://www.facebook.com/"])
        .spawn()
        .map_err(|_| "Không mở được Chrome cho Groups.")?;
    Ok(())
}

#[tauri::command]
async fn send_reply(
    app: AppHandle,
    post_id: String,
    comment_id: Option<String>,
    body: String,
) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let _send = FACEBOOK_SEND
            .try_lock()
            .map_err(|_| "Groups đang gửi một phản hồi khác.")?;
        let profile = facebook_profile(&app)?;
        if !profile.is_dir() {
            return Err("Hãy kết nối Facebook trước khi gửi.".into());
        }
        let database = database_connection(&app)?;
        worker_response(json!({
            "action": "send_reply", "post_id": post_id, "comment_id": comment_id,
            "body": body, "database": database, "profile": profile,
        }))
    })
    .await
    .map_err(|_| "Tác vụ gửi phản hồi bị gián đoạn.")?
}

#[tauri::command]
fn open_post(url: String) -> Result<(), String> {
    let parsed = tauri::Url::parse(&url).map_err(|_| "Link bài viết không hợp lệ.")?;
    if parsed.scheme() != "https"
        || !matches!(
            parsed.host_str(),
            Some("www.facebook.com" | "facebook.com" | "m.facebook.com")
        )
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.port().is_some()
    {
        return Err("Link bài viết không hợp lệ.".into());
    }
    tauri_plugin_opener::open_url(parsed.as_str(), None::<&str>)
        .map_err(|_| "Không mở được bài viết.".into())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            scan,
            read_history,
            open_post,
            draft_reply,
            knowledge,
            connect_facebook,
            send_reply
        ])
        .run(tauri::generate_context!())
        .expect("Failed to start Groups");
}
