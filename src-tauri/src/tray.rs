//! The icon next to the clock: a click shows or hides the panel, the menu can quit.

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{include_image, App, AppHandle, Emitter, Manager};

/// The logo in one color, drawn from `assets/brand/agentdock-tray-template.svg` at each size.
const GLYPH_16: Image<'_> = include_image!("icons/tray/16x16.png");
const GLYPH_32: Image<'_> = include_image!("icons/tray/32x32.png");
/// Violet: far from the colors of the states, and seen on a light and on a dark taskbar.
const DEV_DOT: [u8; 3] = [0x8b, 0x5c, 0xf6];

/// Windows shows the icon at 16 px at 100%, and larger on a scaled screen. Shrinking the large one blurs it.
fn glyph_for(scale: f64, dev: bool) -> Image<'static> {
    let glyph = if scale > 1.0 { GLYPH_32 } else { GLYPH_16 };
    if dev {
        with_dot(&glyph)
    } else {
        glyph
    }
}

/// The glyph with a dot in its bottom right corner, and a clear ring that keeps the two apart.
fn with_dot(glyph: &Image<'_>) -> Image<'static> {
    let (width, height) = (glyph.width(), glyph.height());
    let size = f64::from(width);
    let (radius, ring) = (size * 5.0 / 32.0, size / 16.0);
    let mut rgba = glyph.rgba().to_vec();
    for (i, pixel) in rgba.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let from_center = |at: usize| at as f64 + 0.5 - (size - radius);
        let distance = from_center(i % width as usize).hypot(from_center(i / width as usize));
        // How much of the pixel a disc of this radius covers, for a smooth edge.
        let covered = |radius: f64| (radius - distance + 0.5).clamp(0.0, 1.0);
        let dot = covered(radius);
        if dot > 0.0 {
            pixel[..3].copy_from_slice(&DEV_DOT);
            pixel[3] = (dot * 255.0).round() as u8;
        } else {
            pixel[3] = (f64::from(pixel[3]) * (1.0 - covered(radius + ring))).round() as u8;
        }
    }
    Image::new_owned(rgba, width, height)
}

/// The words of the tooltip and of the menu item that quits: `agentdock` or `agentdock Dev`.
fn labels(product_name: Option<&str>) -> (String, String) {
    let name = product_name.unwrap_or("agentdock");
    (name.into(), format!("Quit {name}"))
}

/// Asks the page to open or close the panel, and gives it the keyboard.
pub fn toggle(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit("dock:toggle", ());
        let _ = window.set_focus();
    }
}

pub fn create(app: &App) -> tauri::Result<()> {
    let config = app.config();
    let (tooltip, quit) = labels(config.product_name.as_deref());
    let open = MenuItem::with_id(app, "toggle", "Open or close", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", quit, true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let screen = app.primary_monitor().ok().flatten();
    let scale = screen.map_or(1.0, |m| m.scale_factor());
    TrayIconBuilder::new()
        // macOS tints it to match the menu bar. Windows draws it as it is.
        .icon_templated(glyph_for(scale, crate::is_dev(&config.identifier)))
        .tooltip(tooltip)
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
            for dev in [false, true] {
                let glyph = glyph_for(scale, dev);
                assert_eq!((glyph.width(), glyph.height()), (size, size), "at {scale}");
            }
        }
    }

    #[test]
    fn only_the_dev_build_has_a_dot_and_only_in_the_bottom_right_corner() {
        for (scale, base) in [(1.0, GLYPH_16), (2.0, GLYPH_32)] {
            assert_eq!(glyph_for(scale, false).rgba(), base.rgba());

            let dev = glyph_for(scale, true);
            let size = base.width() as usize;
            let mut full = 0;
            for (i, (new, old)) in dev.rgba().chunks(4).zip(base.rgba().chunks(4)).enumerate() {
                let (x, y) = (i % size, i / size);
                if x < size / 2 || y < size / 2 {
                    assert_eq!(new, old, "{x}, {y} at {scale}");
                }
                // Black like the glyph, or the color of the dot: never a mix of the two.
                assert!(new[3] == 0 || new[..3] == [0, 0, 0] || new[..3] == DEV_DOT);
                full += usize::from(new[..3] == DEV_DOT && new[3] == 255);
            }
            // Small, but there: between a twentieth and a tenth of the icon.
            assert!(
                (size * size / 20..size * size / 10).contains(&full),
                "{full} at {scale}"
            );
        }
    }

    #[test]
    fn the_tooltip_and_the_menu_name_the_build() {
        let words = |name| labels(Some(name));
        assert_eq!(words("agentdock"), ("agentdock".into(), "Quit agentdock".into()));
        assert_eq!(
            words("agentdock Dev"),
            ("agentdock Dev".into(), "Quit agentdock Dev".into())
        );
        assert_eq!(labels(None), words("agentdock"));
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
