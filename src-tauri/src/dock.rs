//! Places the dock at the top center of the screen and tells the page when the pointer enters or leaves it.
//!
//! The window always keeps the size of the open panel, and lets clicks through while the dock is closed.
//! Resizing it on every hover would make the content jump.

use std::sync::Mutex;
use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};

const PANEL_WIDTH: f64 = 416.0;
const PANEL_MAX_HEIGHT: f64 = 760.0;
/// Between the top of the screen and the dock. The page draws it, as `--gap`.
const GAP: f64 = 12.0;
const BOTTOM: f64 = 24.0;
const TICK: Duration = Duration::from_millis(60);
const TICKS_PER_PLACEMENT: u32 = 25;

/// In physical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Rect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
}

impl Rect {
    fn contains(&self, x: f64, y: f64) -> bool {
        x >= self.x as f64
            && y >= self.y as f64
            && x < self.x as f64 + self.width as f64
            && y < self.y as f64 + self.height as f64
    }
}

/// What the page last asked for. Sizes are in logical pixels, and heights include the gap above the dock.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    /// Position in the list of screens from left to right. The main one when absent or unplugged.
    screen: Option<usize>,
    open: bool,
    bar_width: f64,
    bar_height: f64,
    panel_width: f64,
    panel_height: f64,
}

#[derive(Default)]
pub struct Dock(Mutex<Layout>);

impl Dock {
    fn layout(&self) -> Layout {
        *self.0.lock().unwrap_or_else(|e| e.into_inner())
    }
}

#[tauri::command]
pub fn dock_layout(dock: State<'_, Dock>, layout: Layout) {
    *dock.0.lock().unwrap_or_else(|e| e.into_inner()) = layout;
}

/// The window: always as large as the open panel, at the top center of the work area.
fn panel_rect(work: Rect, scale: f64) -> Rect {
    let px = |v: f64| (v * scale).round();
    let width = px(PANEL_WIDTH).min(work.width as f64) as u32;
    let height = px(GAP + PANEL_MAX_HEIGHT)
        .min(work.height as f64 - px(BOTTOM))
        .max(1.0) as u32;
    Rect {
        x: work.x + (work.width - width) as i32 / 2,
        y: work.y,
        width,
        height,
    }
}

/// The part of the window that reacts to the pointer. It starts at the top of the screen, so that throwing the
/// pointer against it works.
fn live_rect(window: Rect, scale: f64, layout: Layout) -> Rect {
    let (width, height) = if layout.open {
        (layout.panel_width, layout.panel_height)
    } else {
        (layout.bar_width, layout.bar_height)
    };
    let width = ((width * scale).round() as u32).min(window.width);
    let height = ((height * scale).round() as u32).min(window.height);
    Rect {
        x: window.x + (window.width - width) as i32 / 2,
        y: window.y,
        width,
        height,
    }
}

fn target(window: &WebviewWindow, layout: Layout) -> Option<(Rect, f64)> {
    let chosen = layout.screen.and_then(|index| {
        let mut screens = window.available_monitors().ok()?;
        screens.sort_by_key(|m| (m.position().x, m.position().y));
        screens.into_iter().nth(index)
    });
    let monitor = match chosen {
        Some(monitor) => monitor,
        None => window.primary_monitor().ok()??,
    };
    let area = monitor.work_area();
    let work = Rect {
        x: area.position.x,
        y: area.position.y,
        width: area.size.width,
        height: area.size.height,
    };
    let scale = monitor.scale_factor();
    Some((panel_rect(work, scale), scale))
}

fn place(window: &WebviewWindow, rect: Rect) {
    let _ = window.set_position(PhysicalPosition::new(rect.x, rect.y));
    let _ = window.set_size(PhysicalSize::new(rect.width, rect.height));
}

/// Follows the pointer, and the screen when its size, scale or taskbar changes.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        let mut placed: Option<(Rect, f64)> = None;
        let mut spot = None;
        let mut inside = None;
        let mut tick = 0;
        loop {
            std::thread::sleep(TICK);
            let layout = app.state::<Dock>().layout();
            tick = (tick + 1) % TICKS_PER_PLACEMENT;
            if spot != Some(layout.screen) || tick == 0 {
                let wanted = target(&window, layout);
                if wanted.is_some() && wanted != placed {
                    placed = wanted;
                    if let Some((rect, _)) = placed {
                        place(&window, rect);
                    }
                }
                spot = Some(layout.screen);
            }
            let (Some((rect, scale)), Ok(pointer)) = (placed, app.cursor_position()) else {
                continue;
            };
            let now = live_rect(rect, scale, layout).contains(pointer.x, pointer.y);
            if inside != Some(now) {
                inside = Some(now);
                let _ = window.set_ignore_cursor_events(!now);
                let _ = window.emit("dock:pointer", now);
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    const WORK: Rect = Rect {
        x: 0,
        y: 0,
        width: 1920,
        height: 1032,
    };
    /// The bar and the panel as the page measures them, with the gap above them.
    const CLOSED: Layout = Layout {
        screen: None,
        open: false,
        bar_width: 244.0,
        bar_height: 42.0,
        panel_width: 396.0,
        panel_height: 412.0,
    };

    #[test]
    fn sits_at_the_top_center() {
        let rect = panel_rect(WORK, 1.0);
        assert_eq!((rect.x, rect.y, rect.width, rect.height), (752, 0, 416, 772));
    }

    #[test]
    fn fits_a_small_scaled_screen_and_a_second_monitor() {
        let work = Rect {
            x: -1280,
            y: 40,
            width: 1280,
            height: 680,
        };
        let rect = panel_rect(work, 1.5);
        assert_eq!((rect.x, rect.y), (-952, 40));
        assert_eq!((rect.width, rect.height), (624, 680 - 36));
    }

    #[test]
    fn only_the_bar_reacts_while_closed() {
        let bar = live_rect(panel_rect(WORK, 1.0), 1.0, CLOSED);
        // Centered on the screen, from its very top.
        assert!(bar.contains(960.0, 0.0));
        assert!(bar.contains(838.0, 41.0));
        assert!(bar.contains(1081.0, 41.0));
        assert!(!bar.contains(837.0, 20.0));
        assert!(!bar.contains(1082.0, 20.0));
        assert!(!bar.contains(960.0, 42.0));
    }

    #[test]
    fn the_asleep_pill_reacts_on_a_scaled_screen() {
        let pill = Layout {
            bar_width: 90.0,
            bar_height: 36.0,
            ..CLOSED
        };
        let live = live_rect(panel_rect(WORK, 1.5), 1.5, pill);
        // 135 px around the center at 960: an odd width leans half a pixel to the left.
        assert_eq!((live.x, live.y, live.width, live.height), (892, 0, 135, 54));
    }

    #[test]
    fn the_open_panel_reacts_downward_from_the_same_center() {
        let open = Layout { open: true, ..CLOSED };
        let panel = live_rect(panel_rect(WORK, 1.0), 1.0, open);
        assert!(panel.contains(762.0, 411.0));
        assert!(panel.contains(1157.0, 0.0));
        assert!(!panel.contains(761.0, 100.0));
        assert!(!panel.contains(1158.0, 100.0));
        assert!(!panel.contains(960.0, 412.0));
        // Never beyond the window.
        let tall = Layout {
            panel_height: 2000.0,
            ..open
        };
        assert_eq!(live_rect(panel_rect(WORK, 1.0), 1.0, tall).height, 772);
    }
}
