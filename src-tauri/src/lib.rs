mod dock;
mod feedback;
mod github;
mod live;
mod tray;

use tauri::Manager;

/// Whether this is `agentdock Dev`, the build of `tauri.dev.conf.json`. `isDevBuild` in `platform.ts` does the same.
fn is_dev(identifier: &str) -> bool {
    identifier.ends_with(".dev")
}

/// Starts the app again once an update is in place. The installer of Windows does it by itself.
#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.request_restart();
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
            // Like on Windows: only the icon in the menu bar, nothing in the Dock nor in the app switcher.
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            // The stable app and the dev build each have their own key.
            app.manage(live::grok_build::GrokBuild::new(&app.config().identifier));
            tray::create(app)?;
            dock::watch(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            github::github_query,
            github::github_runs,
            github::github_run_jobs,
            github::github_commit_files,
            feedback::submit_feedback,
            live::live_sessions,
            live::grok_build::grok_build_agents,
            live::grok_build::grok_build_set_key,
            live::grok_build::grok_build_remove_key,
            dock::dock_layout,
            restart_app
        ])
        .build(tauri::generate_context!())
        .expect("agentdock could not start")
        .run(|_app, _event| {
            // macOS never starts an open app twice: it tells the one that runs, so the plugin above sees nothing.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                tray::toggle(_app);
            }
        });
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
