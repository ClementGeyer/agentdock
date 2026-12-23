//! Places the dock on the edge of the screen and tells the page when the pointer enters or leaves it.
//!
//! The window always keeps the size of the open panel, and lets clicks through while the dock is closed.
//! Resizing it on every hover would make the content jump.

use std::sync::Mutex;
use std::time::Duration;

use serde::Deserialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};

const PANEL_WIDTH: f64 = 416.0;
const PANEL_MAX_HEIGHT: f64 = 760.0;
/// Leaves the title bar buttons of maximized windows reachable.
const TOP: f64 = 72.0;
const BOTTOM: f64 = 24.0;
const TICK: Duration = Duration::from_millis(60);
const TICKS_PER_PLACEMENT: u32 = 25;

#[derive(Clone, Copy, Debug, Default, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Left,
    #[default]
    Right,
}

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

/// What the page last asked for. Sizes are in logical pixels.
#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    side: Side,
    /// Position in the list of screens from left to right. The main one when absent or unplugged.
    screen: Option<usize>,
    open: bool,
    bar_width: f64,
    bar_height: f64,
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

fn panel_rect(work: Rect, scale: f64, side: Side) -> Rect {
    let px = |v: f64| (v * scale).round();
    let width = px(PANEL_WIDTH).min(work.width as f64) as u32;
    let height = px(PANEL_MAX_HEIGHT)
        .min(work.height as f64 - px(TOP + BOTTOM))
        .max(1.0) as u32;
    Rect {
        x: match side {
            Side::Left => work.x,
            Side::Right => work.x + work.width as i32 - width as i32,
        },
        y: work.y + px(TOP) as i32,
        width,
        height,
    }
}

/// The part of the window that reacts to the pointer.
fn live_rect(panel: Rect, scale: f64, layout: Layout) -> Rect {
    let (width, height) = if layout.open {
        (PANEL_WIDTH, layout.panel_height)
    } else {
        (layout.bar_width, layout.bar_height)
    };
    let width = ((width * scale).round() as u32).min(panel.width);
    let height = ((height * scale).round() as u32).min(panel.height);
    let x = match layout.side {
        Side::Left => panel.x,
        Side::Right => panel.x + (panel.width - width) as i32,
    };
    Rect {
        x,
        y: panel.y,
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
    Some((panel_rect(work, scale, layout.side), scale))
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
            if spot != Some((layout.side, layout.screen)) || tick == 0 {
                let wanted = target(&window, layout);
                if wanted.is_some() && wanted != placed {
                    placed = wanted;
                    if let Some((rect, _)) = placed {
                        place(&window, rect);
                    }
                }
                spot = Some((layout.side, layout.screen));
            }
            let (Some((panel, scale)), Ok(pointer)) = (placed, app.cursor_position()) else {
                continue;
            };
            let now = live_rect(panel, scale, layout).contains(pointer.x, pointer.y);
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
    const CLOSED: Layout = Layout {
        side: Side::Right,
        screen: None,
        open: false,
        bar_width: 40.0,
        bar_height: 200.0,
        panel_height: 400.0,
    };

    #[test]
    fn sits_on_the_chosen_edge() {
        let right = panel_rect(WORK, 1.0, Side::Right);
        assert_eq!(
            (right.x, right.y, right.width, right.height),
            (1504, 72, 416, 760)
        );
        assert_eq!(panel_rect(WORK, 1.0, Side::Left).x, 0);
    }

    #[test]
    fn fits_a_small_scaled_screen_and_a_second_monitor() {
        let work = Rect {
            x: -1280,
            y: 40,
            width: 1280,
            height: 680,
        };
        let rect = panel_rect(work, 1.5, Side::Right);
        assert_eq!((rect.x + rect.width as i32, rect.y), (0, 148));
        assert_eq!(rect.height, 680 - 144);
    }

    #[test]
    fn only_the_bar_reacts_while_closed() {
        let panel = panel_rect(WORK, 1.0, Side::Right);
        let bar = live_rect(panel, 1.0, CLOSED);
        assert!(bar.contains(1919.0, 72.0));
        assert!(bar.contains(1880.0, 271.0));
        assert!(!bar.contains(1879.0, 100.0));
        assert!(!bar.contains(1900.0, 272.0));
        let open = live_rect(panel, 1.0, Layout { open: true, ..CLOSED });
        assert!(open.contains(1510.0, 471.0));
        assert!(!open.contains(1510.0, 472.0));
    }
}
