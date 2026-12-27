//! The icon next to the clock: a click shows or hides the panel, the menu can quit.

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{include_image, App, AppHandle, Emitter, Manager};

/// The logo in one color, drawn from `assets/brand/agentdock-tray-template.svg` at each size.
const GLYPH_16: Image<'_> = include_image!("icons/tray/16x16.png");
const GLYPH_32: Image<'_> = include_image!("icons/tray/32x32.png");

/// Windows shows the icon at 16 px at 100%, and larger on a scaled screen. Shrinking the large one blurs it.
fn glyph_for(scale: f64) -> Image<'static> {
    if scale > 1.0 {
        GLYPH_32
    } else {
        GLYPH_16
    }
}

/// Asks the page to open or close the panel, and gives it the keyboard.
pub fn toggle(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit("dock:toggle", ());
        let _ = window.set_focus();
    }
}

pub fn create(app: &App) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "toggle", "Open or close", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit agentdock", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let screen = app.primary_monitor().ok().flatten();
    let scale = screen.map_or(1.0, |m| m.scale_factor());
    TrayIconBuilder::new()
        // macOS tints it to match the menu bar. Windows draws it as it is.
        .icon_templated(glyph_for(scale))
        .tooltip("agentdock")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "toggle" => toggle(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_scale_gets_the_glyph_drawn_for_it() {
        for (scale, size) in [(1.0, 16), (1.25, 32), (1.5, 32), (2.0, 32)] {
            let glyph = glyph_for(scale);
            assert_eq!((glyph.width(), glyph.height()), (size, size), "at {scale}");
        }
    }

    #[test]
    fn the_glyph_is_black_on_a_transparent_background() {
        for glyph in [GLYPH_16, GLYPH_32] {
            let pixels: Vec<&[u8]> = glyph.rgba().chunks(4).collect();
            assert!(pixels.iter().all(|p| p[3] == 0 || p[..3] == [0, 0, 0]));
            assert!(pixels.iter().any(|p| p[3] == 255));
            assert_eq!(pixels[0][3], 0);
        }
    }
}
