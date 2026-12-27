mod dock;
mod feedback;
mod github;
mod tray;

/// Whether this is `agentdock Dev`, the build of `tauri.dev.conf.json`. `isDevBuild` in `platform.ts` does the same.
fn is_dev(identifier: &str) -> bool {
    identifier.ends_with(".dev")
}

pub fn run() {
    let builder = tauri::Builder::default()
        // Starting the app again opens the one that is already running.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            tray::toggle(app)
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ));
    // Asks GitHub Releases without the gh token, and only installs what the key in tauri.conf.json has signed.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    builder
        .manage(github::GitHub::new())
        .manage(dock::Dock::default())
        .setup(|app| {
            tray::create(app)?;
            dock::watch(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            github::github_query,
            github::github_runs,
            github::github_run_jobs,
            feedback::submit_feedback,
            dock::dock_layout
        ])
        .run(tauri::generate_context!())
        .expect("agentdock could not start");
}

#[cfg(test)]
mod tests {
    use super::is_dev;

    #[test]
    fn only_the_identifier_of_the_dev_build_is_a_dev_one() {
        for (config, dev) in [
            (include_str!("../tauri.conf.json"), false),
            (include_str!("../tauri.dev.conf.json"), true),
        ] {
            let config: serde_json::Value = serde_json::from_str(config).unwrap();
            let identifier = config["identifier"].as_str().unwrap();
            assert_eq!(is_dev(identifier), dev, "{identifier}");
        }
    }
}
