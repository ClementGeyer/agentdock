mod github;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|_app, _args, _cwd| {}))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .manage(github::GitHub::new())
        .invoke_handler(tauri::generate_handler![github::github_query, github::github_runs])
        .run(tauri::generate_context!())
        .expect("agentdock could not start");
}
