//! Places the dock on the screen, moves it when the closed bar is dragged, and tells the page when the pointer enters or leaves it.
//!
//! The window always keeps the size of the open panel, and lets clicks through around the closed bar.
//! Resizing it on every hover would make the content jump.

use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewWindow};

const PANEL_WIDTH: f64 = 416.0;
const PANEL_MAX_HEIGHT: f64 = 760.0;
/// Between the dock and the edges of the work area. The page draws it above or below the dock, as `--gap`.
const GAP: f64 = 12.0;
/// A bar dropped this close to an edge, or to the center, jumps to it.
const SNAP: f64 = 24.0;
/// How far the pointer moves before a press becomes a drag. As in `position.ts`.
const DRAG_FROM: f64 = 5.0;
const TICK: Duration = Duration::from_millis(60);
const DRAG_TICK: Duration = Duration::from_millis(8);
const TICKS_PER_PLACEMENT: u32 = 25;
/// Long enough for the page to paint the dock hidden, before the bar changes place in the window.
const HIDE: Duration = Duration::from_millis(50);

/// In physical pixels, like everything below that is not said to be logical.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Rect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl Rect {
    fn right(&self) -> f64 {
        self.x + self.width
    }

    fn bottom(&self) -> f64 {
        self.y + self.height
    }

    fn center(&self) -> (f64, f64) {
        (self.x + self.width / 2.0, self.y + self.height / 2.0)
    }

    fn contains(&self, (x, y): (f64, f64)) -> bool {
        x >= self.x && y >= self.y && x < self.right() && y < self.bottom()
    }

    /// Moved the least possible to be inside `area`, away from its edges.
    fn inside(self, area: Rect, margin: f64) -> Rect {
        let fit = |v: f64, from: f64, to: f64| v.min(to).max(from).round();
        Rect {
            x: fit(self.x, area.x + margin, area.right() - margin - self.width),
            y: fit(self.y, area.y + margin, area.bottom() - margin - self.height),
            ..self
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
struct Screen {
    bounds: Rect,
    /// Without the taskbar.
    work: Rect,
    scale: f64,
    main: bool,
}

impl Screen {
    fn px(&self, logical: f64) -> f64 {
        (logical * self.scale).round()
    }
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Anchor {
    Top,
    Bottom,
    Free,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Align {
    Left,
    Center,
    Right,
    Free,
}

/// Where the closed bar is parked, as the page saves it. See `position.ts`.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
struct Position {
    anchor: Anchor,
    align: Align,
    /// Fractions of the work area. A snapped side is always at `GAP` from its edge, so they are only read when free:
    /// the same fraction would drift away from the edge on a larger screen or at another scale.
    x: f64,
    y: f64,
    #[serde(default)]
    locked: bool,
}

impl Default for Position {
    fn default() -> Self {
        Position {
            anchor: Anchor::Bottom,
            align: Align::Right,
            x: 1.0,
            y: 1.0,
            locked: false,
        }
    }
}

/// Anything that is not a place becomes the default one, and only the lock is kept.
fn read_position<'de, D: Deserializer<'de>>(from: D) -> Result<Position, D::Error> {
    let saved = Value::deserialize(from)?;
    let locked = saved["locked"].as_bool().unwrap_or(false);
    let fraction = |v: f64| (0.0..=1.0).contains(&v);
    let position = serde_json::from_value(saved)
        .ok()
        .filter(|p: &Position| fraction(p.x) && fraction(p.y));
    Ok(position.unwrap_or(Position {
        locked,
        ..Position::default()
    }))
}

/// What the page last asked for. Sizes are in logical pixels, outline included.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    /// Position in the list of screens from left to right. The main one when absent or unplugged.
    screen: Option<usize>,
    #[serde(default, deserialize_with = "read_position")]
    position: Position,
    open: bool,
    bar_width: f64,
    bar_height: f64,
    panel_width: f64,
    panel_height: f64,
}

impl Layout {
    fn can_move(&self) -> bool {
        !self.open && !self.position.locked
    }
}

#[derive(Default)]
struct Asked {
    /// None until the page has measured itself.
    layout: Option<Layout>,
    /// Where the pointer was when the left button went down on the closed bar.
    press: Option<(f64, f64)>,
}

impl Asked {
    fn press(&mut self, pointer: Option<(f64, f64)>) {
        self.press = pointer.filter(|_| self.layout.is_some_and(|l| l.can_move()));
    }
}

#[derive(Default)]
pub struct Dock {
    asked: Mutex<Asked>,
    changed: Condvar,
}

impl Dock {
    fn asked(&self) -> MutexGuard<'_, Asked> {
        self.asked.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Changes what is asked and wakes the watcher up.
    fn ask(&self, change: impl FnOnce(&mut Asked)) {
        change(&mut self.asked());
        self.changed.notify_one();
    }

    /// Until the next tick, or until the page asks for something.
    fn wait(&self) -> (Option<Layout>, Option<(f64, f64)>) {
        let asked = self.asked();
        let tick = if asked.press.is_some() { DRAG_TICK } else { TICK };
        let (asked, _) = self
            .changed
            .wait_timeout(asked, tick)
            .unwrap_or_else(|e| e.into_inner());
        (asked.layout, asked.press)
    }
}

#[tauri::command]
pub fn dock_layout(dock: State<'_, Dock>, layout: Layout) {
    dock.ask(|asked| asked.layout = Some(layout));
}

/// The left button went down or up on the closed bar. The page cannot say more: the bar moves under the pointer.
#[tauri::command]
pub fn dock_drag(app: AppHandle, dock: State<'_, Dock>, down: bool) {
    let pointer = app.cursor_position().ok().filter(|_| down);
    dock.ask(|asked| asked.press(pointer.map(|p| (p.x, p.y))));
}

/// Where everything goes for a layout.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Spot {
    screen: Screen,
    window: Rect,
    /// The closed bar, on the screen.
    bar: Rect,
    /// The left edge and the width of the open panel.
    panel: (f64, f64),
    /// The panel grows upward from the bottom edge of the bar, instead of downward from its top edge.
    up: bool,
    /// Where the bar is along the panel: 0 at its left edge, 0.5 at its center, 1 at its right edge.
    pivot: f64,
}

fn spot_for(screen: Screen, layout: Layout) -> Spot {
    let px = |v: f64| screen.px(v);
    let (work, gap) = (screen.work, px(GAP));
    let Position {
        anchor, align, x, y, ..
    } = layout.position;
    let (width, height) = (px(layout.bar_width), px(layout.bar_height));
    let bar = Rect {
        x: match align {
            Align::Left => work.x,
            Align::Center => work.center().0 - width / 2.0,
            Align::Right => work.right(),
            Align::Free => work.x + x * work.width - width / 2.0,
        },
        y: match anchor {
            Anchor::Top => work.y,
            Anchor::Bottom => work.bottom(),
            Anchor::Free => work.y + y * work.height - height / 2.0,
        },
        width,
        height,
    }
    .inside(work, gap);

    let up = match anchor {
        Anchor::Top => false,
        Anchor::Bottom => true,
        Anchor::Free => bar.center().1 > work.center().1,
    };
    let pivot = match align {
        Align::Left => 0.0,
        Align::Center => 0.5,
        Align::Right => 1.0,
        Align::Free if bar.center().0 > work.center().0 => 1.0,
        Align::Free => 0.0,
    };
    // Only a screen narrower than two panels has to shift it.
    let panel_width = px(layout.panel_width);
    let spare = panel_width - width;
    let wanted = bar.x - spare * pivot;
    let panel_x = wanted.min(work.right() - gap - panel_width).max(work.x + gap);
    let pivot = if panel_x == wanted || spare <= 0.0 {
        pivot
    } else {
        ((bar.x - panel_x) / spare).clamp(0.0, 1.0)
    };

    let room = if up {
        bar.bottom() - gap - work.y
    } else {
        work.bottom() - gap - bar.y
    };
    let window_width = px(PANEL_WIDTH);
    let window_height = gap + px(PANEL_MAX_HEIGHT).min(room);
    Spot {
        screen,
        window: Rect {
            x: (panel_x - (window_width - panel_width) / 2.0).round(),
            y: if up {
                bar.bottom() + gap - window_height
            } else {
                bar.y - gap
            },
            width: window_width,
            height: window_height,
        },
        bar,
        panel: (panel_x, panel_width),
        up,
        pivot,
    }
}

/// The part of the window that reacts to the pointer. It reaches the edge the bar is anchored to, so that throwing the
/// pointer against it works.
fn live_rect(spot: Spot, layout: Layout) -> Rect {
    let gap = spot.screen.px(GAP);
    let edge = match layout.position.anchor {
        Anchor::Free => 0.0,
        _ => gap,
    };
    let (x, width, height) = if layout.open {
        let height = spot.screen.px(layout.panel_height).min(spot.window.height - gap);
        (spot.panel.0, spot.panel.1, height)
    } else {
        (spot.bar.x, spot.bar.width, spot.bar.height)
    };
    Rect {
        x,
        y: if spot.up {
            spot.bar.bottom() - height
        } else {
            spot.bar.y - edge
        },
        width,
        height: height + edge,
    }
}

fn is_drag(from: (f64, f64), to: (f64, f64), scale: f64) -> bool {
    (to.0 - from.0).hypot(to.1 - from.1) >= DRAG_FROM * scale
}

/// The bar, while it follows the pointer.
struct Drag {
    screens: Vec<Screen>,
    /// The one under the pointer.
    screen: usize,
    /// From the corner of the bar to the pointer, in logical pixels.
    grip: (f64, f64),
    /// From the corner of the window to the corner of the bar, in logical pixels. The page does not redraw meanwhile.
    offset: (f64, f64),
    bar: Rect,
}

impl Drag {
    fn new(screens: Vec<Screen>, spot: Spot, from: (f64, f64)) -> Self {
        let Spot { bar, window, .. } = spot;
        let scale = spot.screen.scale;
        Drag {
            screen: screens
                .iter()
                .position(|s| s.bounds == spot.screen.bounds)
                .unwrap_or(0),
            screens,
            grip: ((from.0 - bar.x) / scale, (from.1 - bar.y) / scale),
            offset: ((bar.x - window.x) / scale, (bar.y - window.y) / scale),
            bar,
        }
    }

    fn follow(&mut self, pointer: (f64, f64), layout: Layout) {
        if let Some(under) = self.screens.iter().position(|s| s.bounds.contains(pointer)) {
            self.screen = under;
        }
        let Some(screen) = self.screens.get(self.screen) else {
            return;
        };
        self.bar = Rect {
            x: pointer.0 - self.grip.0 * screen.scale,
            y: pointer.1 - self.grip.1 * screen.scale,
            width: screen.px(layout.bar_width),
            height: screen.px(layout.bar_height),
        }
        .inside(screen.work, screen.px(GAP));
    }

    /// The layout once the bar is dropped where it is.
    fn dropped(&self, layout: Layout) -> Layout {
        let Some(screen) = self.screens.get(self.screen) else {
            return layout;
        };
        Layout {
            // The main screen stays "the main one", unless it was chosen by its place.
            screen: (!screen.main || layout.screen == Some(self.screen)).then_some(self.screen),
            position: snap(self.bar, *screen, layout.position.locked),
            ..layout
        }
    }
}

/// The position of a bar dropped at `bar`: against the edges and the center it is close to.
fn snap(bar: Rect, screen: Screen, locked: bool) -> Position {
    let work = screen.work;
    let near = |distance: f64| distance.abs() <= SNAP * screen.scale;
    let fraction = |v: f64, from: f64, size: f64| ((v - from) / size).clamp(0.0, 1.0);
    let (center_x, center_y) = bar.center();
    let anchor = if near(bar.y - work.y) {
        Anchor::Top
    } else if near(work.bottom() - bar.bottom()) {
        Anchor::Bottom
    } else {
        Anchor::Free
    };
    let gap = screen.px(GAP);
    let (align, x) = if near(bar.x - work.x) {
        (Align::Left, work.x + gap)
    } else if near(work.right() - bar.right()) {
        (Align::Right, work.right() - gap)
    } else if near(center_x - work.center().0) {
        (Align::Center, work.center().0)
    } else {
        (Align::Free, center_x)
    };
    Position {
        anchor,
        align,
        x: fraction(x, work.x, work.width),
        y: fraction(center_y, work.y, work.height),
        locked,
    }
}

/// From left to right.
fn screens(window: &WebviewWindow) -> Vec<Screen> {
    let rect = |p: PhysicalPosition<i32>, s: PhysicalSize<u32>| Rect {
        x: p.x.into(),
        y: p.y.into(),
        width: s.width.into(),
        height: s.height.into(),
    };
    let main = window.primary_monitor().ok().flatten().map(|m| *m.position());
    let mut monitors = window.available_monitors().unwrap_or_default();
    monitors.sort_by_key(|m| (m.position().x, m.position().y));
    let screen = |m: &tauri::Monitor| Screen {
        bounds: rect(*m.position(), *m.size()),
        work: rect(m.work_area().position, m.work_area().size),
        scale: m.scale_factor(),
        main: Some(*m.position()) == main,
    };
    monitors.iter().map(screen).collect()
}

/// The chosen screen, or the main one when it is unplugged.
fn chosen(screens: &[Screen], wanted: Option<usize>) -> Option<Screen> {
    let main = || screens.iter().find(|s| s.main).or(screens.first());
    wanted.and_then(|index| screens.get(index)).or_else(main).copied()
}

fn is_at(window: &WebviewWindow, rect: Rect) -> bool {
    let (Ok(at), Ok(size)) = (window.outer_position(), window.inner_size()) else {
        return true;
    };
    (f64::from(at.x), f64::from(at.y)) == (rect.x, rect.y)
        && (f64::from(size.width), f64::from(size.height)) == (rect.width, rect.height)
}

fn move_to(window: &WebviewWindow, x: f64, y: f64) {
    let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
}

/// Tells the page where the bar is in the window. See `usePlacement.ts`.
#[derive(Clone, Serialize)]
struct Placed {
    up: bool,
    pivot: f64,
    shown: bool,
    /// How far the window just moved because the bar changed size, in logical pixels.
    shift: (f64, f64),
}

/// Puts the window at its new spot. A bar that changes place inside the window is hidden meanwhile: the window and the
/// page never move in the same frame, and the bar would flash at the wrong place.
fn settle(window: &WebviewWindow, old: Option<Spot>, new: Spot, resized: bool) {
    let mut placed = Placed {
        up: new.up,
        pivot: new.pivot,
        shown: false,
        shift: (0.0, 0.0),
    };
    let turned = old.map(|o| (o.up, o.pivot)) != Some((new.up, new.pivot));
    if turned {
        let _ = window.emit("dock:placed", placed.clone());
        std::thread::sleep(HIDE);
    }
    if !is_at(window, new.window) {
        move_to(window, new.window.x, new.window.y);
        let _ = window.set_size(PhysicalSize::new(
            new.window.width as u32,
            new.window.height as u32,
        ));
    }
    if let Some(old) = old.filter(|o| resized && !turned && o.screen == new.screen) {
        let scale = new.screen.scale;
        placed.shift = (
            (new.window.x - old.window.x) / scale,
            (new.window.y - old.window.y) / scale,
        );
    }
    placed.shown = true;
    let _ = window.emit("dock:placed", placed);
}

/// Windows says it even when the button is released outside the window.
#[cfg(windows)]
fn left_button_down() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_SWAPBUTTON};
    // SAFETY: both only read the state of the system.
    unsafe {
        // The key state is about the physical buttons, which left-handed people can swap.
        let button = if GetSystemMetrics(SM_SWAPBUTTON) == 0 {
            VK_LBUTTON
        } else {
            VK_RBUTTON
        };
        GetAsyncKeyState(button.into()) < 0
    }
}

/// Elsewhere, only for development, the page says it.
#[cfg(not(windows))]
fn left_button_down() -> bool {
    true
}

/// Follows the pointer, and the screen when its size, scale or taskbar changes.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        let dock = app.state::<Dock>();
        let mut seen: Option<Layout> = None;
        let mut placed: Option<Spot> = None;
        let mut drag: Option<Drag> = None;
        let mut inside = None;
        let mut tick = 0;
        loop {
            let (asked, press) = dock.wait();
            let (Some(mut layout), Ok(pointer)) = (asked, app.cursor_position()) else {
                continue;
            };
            let pointer = (pointer.x, pointer.y);

            let held = press.filter(|_| layout.can_move() && left_button_down());
            if let (Some(from), Some(spot)) = (held, placed) {
                if drag.is_none() && is_drag(from, pointer, spot.screen.scale) {
                    drag = Some(Drag::new(screens(&window), spot, from));
                }
                if let Some(drag) = &mut drag {
                    drag.follow(pointer, layout);
                    // Between two screens, the window still has the scale of the one that holds most of it.
                    let scale = window.scale_factor().unwrap_or(spot.screen.scale);
                    let (x, y) = drag.offset;
                    move_to(&window, drag.bar.x - x * scale, drag.bar.y - y * scale);
                }
                // The window keeps the pointer until the button is up.
                continue;
            }
            if press.is_some() {
                dock.asked().press(None);
            }
            let dropped = drag.take();
            if let Some(drag) = &dropped {
                layout = drag.dropped(layout);
                if let Some(asked) = &mut dock.asked().layout {
                    (asked.position, asked.screen) = (layout.position, layout.screen);
                }
                let _ = window.emit("dock:moved", (layout.position, layout.screen));
            }

            // The bar can change size behind the open panel, which must not move under the pointer.
            if let Some(seen) = seen.filter(|_| layout.open) {
                layout.bar_width = seen.bar_width;
                layout.bar_height = seen.bar_height;
            }
            tick = (tick + 1) % TICKS_PER_PLACEMENT;
            let changed = seen != Some(layout) || dropped.is_some();
            if changed || tick == 0 {
                if let Some(screen) = chosen(&screens(&window), layout.screen) {
                    let wanted = spot_for(screen, layout);
                    let resized =
                        seen.is_some_and(|s| s.position == layout.position && s.screen == layout.screen);
                    settle(&window, placed, wanted, resized);
                    placed = Some(wanted);
                }
                seen = Some(layout);
                // Windows resizes a window that changes scale after it was placed, so look again at the next tick.
                if changed {
                    tick = TICKS_PER_PLACEMENT - 1;
                }
            }
            let Some(spot) = placed else {
                continue;
            };
            let now = live_rect(spot, layout).contains(pointer);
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

    const fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
        Rect { x, y, width, height }
    }

    /// A 1920 × 1080 screen with the taskbar at the bottom.
    const MAIN: Screen = Screen {
        bounds: rect(0.0, 0.0, 1920.0, 1080.0),
        work: rect(0.0, 0.0, 1920.0, 1032.0),
        scale: 1.0,
        main: true,
    };
    /// On its left and a little lower, at 150%, with the taskbar at the top.
    const SECOND: Screen = Screen {
        bounds: rect(-2560.0, 100.0, 2560.0, 1440.0),
        work: rect(-2560.0, 172.0, 2560.0, 1368.0),
        scale: 1.5,
        main: false,
    };

    fn at(anchor: Anchor, align: Align, x: f64, y: f64) -> Layout {
        Layout {
            screen: None,
            position: Position {
                anchor,
                align,
                x,
                y,
                locked: false,
            },
            open: false,
            bar_width: 100.0,
            bar_height: 30.0,
            panel_width: 396.0,
            panel_height: 400.0,
        }
    }

    fn bottom_right() -> Layout {
        Layout {
            position: Position::default(),
            ..at(Anchor::Free, Align::Free, 0.5, 0.5)
        }
    }

    fn free(x: f64, y: f64) -> Layout {
        at(Anchor::Free, Align::Free, x, y)
    }

    fn open(layout: Layout) -> Rect {
        let layout = Layout { open: true, ..layout };
        live_rect(spot_for(MAIN, layout), layout)
    }

    fn read(position: &str) -> Position {
        let sizes = r#""open":false,"barWidth":1,"barHeight":1,"panelWidth":1,"panelHeight":1"#;
        let json = format!(r#"{{"screen":null,"position":{position},{sizes}}}"#);
        serde_json::from_str::<Layout>(&json).unwrap().position
    }

    #[test]
    fn sits_at_the_bottom_right_by_default() {
        let spot = spot_for(MAIN, bottom_right());
        // 12 px from the right edge, and 12 px above the taskbar.
        assert_eq!(spot.bar, rect(1808.0, 990.0, 100.0, 30.0));
        assert_eq!((spot.up, spot.pivot), (true, 1.0));
        // The window has the size of the open panel, 10 px of air on each side of it, and ends with the work area.
        assert_eq!(spot.window, rect(1502.0, 260.0, 416.0, 772.0));
        assert_eq!(spot.panel, (1512.0, 396.0));
    }

    #[test]
    fn never_covers_a_taskbar_on_any_side() {
        for work in [
            rect(0.0, 48.0, 1920.0, 1032.0),
            rect(60.0, 0.0, 1860.0, 1080.0),
            rect(0.0, 0.0, 1860.0, 1080.0),
        ] {
            let bar = spot_for(Screen { work, ..MAIN }, bottom_right()).bar;
            assert_eq!(
                (bar.right(), bar.bottom()),
                (work.right() - 12.0, work.bottom() - 12.0)
            );
        }
    }

    #[test]
    fn a_top_bar_opens_downward_from_its_center() {
        let layout = at(Anchor::Top, Align::Center, 0.5, 0.0);
        let spot = spot_for(MAIN, layout);
        assert_eq!(spot.bar, rect(910.0, 12.0, 100.0, 30.0));
        assert_eq!(spot.window, rect(752.0, 0.0, 416.0, 772.0));
        assert_eq!((spot.up, spot.pivot), (false, 0.5));
        assert_eq!(open(layout), rect(762.0, 0.0, 396.0, 412.0));
    }

    #[test]
    fn a_free_bar_opens_toward_the_larger_side() {
        let low = spot_for(MAIN, free(0.8, 0.6));
        assert_eq!(low.bar.center(), (1536.0, 619.0));
        assert_eq!((low.up, low.pivot), (true, 1.0));
        // The panel ends with the bar, on the right and at the bottom.
        assert_eq!(low.panel, (low.bar.right() - 396.0, 396.0));
        assert_eq!(open(free(0.8, 0.6)).bottom(), low.bar.bottom());

        let high = spot_for(MAIN, free(0.2, 0.4));
        assert_eq!((high.up, high.pivot), (false, 0.0));
        assert_eq!(high.panel.0, high.bar.x);
        assert_eq!(open(free(0.2, 0.4)).y, high.bar.y);
    }

    #[test]
    fn the_panel_is_as_tall_as_the_room_it_opens_into() {
        for y in [0.3, 0.45, 0.55, 0.7] {
            let layout = Layout {
                panel_height: 5000.0,
                ..free(0.8, y)
            };
            let spot = spot_for(MAIN, layout);
            let panel = open(layout);
            let room = if spot.up {
                spot.bar.bottom() - 12.0
            } else {
                1032.0 - 12.0 - spot.bar.y
            };
            assert_eq!(panel.height, room.min(760.0));
            assert_eq!(spot.window.height, panel.height + 12.0);
            assert!(panel.y >= 12.0 && panel.bottom() <= 1020.0);
        }
    }

    #[test]
    fn the_panel_stays_on_a_screen_too_narrow_for_it() {
        let narrow = Screen {
            work: rect(0.0, 0.0, 600.0, 1032.0),
            ..MAIN
        };
        // From the right half, the panel would start at -31.
        let right = spot_for(narrow, free(0.525, 0.5));
        assert_eq!((right.bar.x, right.panel.0), (265.0, 12.0));
        // The bar keeps its place on the screen, at 253 px of the 296 it can move along the panel.
        assert_eq!(right.pivot, 253.0 / 296.0);
        let left = spot_for(narrow, free(0.45, 0.5));
        assert_eq!((left.bar.x, left.panel.0), (220.0, 192.0));
        assert_eq!(left.pivot, 28.0 / 296.0);
    }

    #[test]
    fn follows_the_scale_and_the_corner_of_a_second_monitor() {
        let spot = spot_for(SECOND, bottom_right());
        // 12 px are 18 at 150%.
        assert_eq!(spot.bar, rect(-168.0, 1477.0, 150.0, 45.0));
        assert_eq!(spot.window, rect(-627.0, 382.0, 624.0, 1158.0));
        let top = spot_for(SECOND, at(Anchor::Top, Align::Left, 0.0, 0.0));
        assert_eq!((top.bar.x, top.bar.y), (-2542.0, 190.0));
        assert_eq!(top.window.y, 172.0);
    }

    #[test]
    fn an_unplugged_screen_gives_way_to_the_main_one() {
        let screens = [SECOND, MAIN];
        assert_eq!(chosen(&screens, Some(0)), Some(SECOND));
        assert_eq!(chosen(&screens, Some(2)), Some(MAIN));
        assert_eq!(chosen(&screens, None), Some(MAIN));
        assert_eq!(chosen(&[], None), None);
    }

    #[test]
    fn a_snapped_bar_keeps_its_edge_when_its_width_changes() {
        for (align, edge) in [
            (Align::Right, (|b| b.right()) as fn(Rect) -> f64),
            (Align::Left, |b| b.x),
            (Align::Center, |b| b.center().0),
        ] {
            let usual = at(Anchor::Bottom, align, 0.5, 1.0);
            let spot = spot_for(MAIN, usual);
            for bar_width in [72.0, 236.0] {
                let layout = Layout { bar_width, ..usual };
                let other = spot_for(MAIN, layout);
                assert_eq!(edge(other.bar), edge(spot.bar));
                assert_eq!(live_rect(other, layout).width, bar_width);
                // Nothing moves on the screen but the free edges of the bar.
                assert_eq!((other.window, other.pivot), (spot.window, spot.pivot));
            }
        }
    }

    #[test]
    fn only_the_bar_reacts_while_closed() {
        let bottom = live_rect(spot_for(MAIN, bottom_right()), bottom_right());
        // Down to the taskbar, and not a pixel around the capsule.
        assert_eq!(bottom, rect(1808.0, 990.0, 100.0, 42.0));
        assert!(bottom.contains((1850.0, 1031.0)));
        assert!(!bottom.contains((1807.0, 1000.0)));
        assert!(!bottom.contains((1908.0, 1000.0)));
        assert!(!bottom.contains((1850.0, 989.0)));

        let top = at(Anchor::Top, Align::Center, 0.5, 0.0);
        assert_eq!(live_rect(spot_for(MAIN, top), top), rect(910.0, 0.0, 100.0, 42.0));

        let spot = spot_for(MAIN, free(0.3, 0.3));
        assert_eq!(live_rect(spot, free(0.3, 0.3)), spot.bar);
    }

    #[test]
    fn the_open_panel_reacts_down_to_the_edge_of_a_bottom_bar() {
        assert_eq!(open(bottom_right()), rect(1512.0, 620.0, 396.0, 412.0));
        // Never beyond the window.
        let tall = Layout {
            panel_height: 2000.0,
            ..bottom_right()
        };
        assert_eq!(open(tall), rect(1512.0, 260.0, 396.0, 772.0));
    }

    #[test]
    fn a_dropped_bar_snaps_to_the_edges_corners_and_center() {
        let drop = |x, y| {
            let p = snap(rect(x, y, 100.0, 30.0), MAIN, false);
            (p.anchor, p.align)
        };
        // 24 px is close, 25 is not.
        assert_eq!(drop(300.0, 24.0), (Anchor::Top, Align::Free));
        assert_eq!(drop(300.0, 25.0), (Anchor::Free, Align::Free));
        assert_eq!(drop(300.0, 978.0), (Anchor::Bottom, Align::Free));
        assert_eq!(drop(300.0, 977.0), (Anchor::Free, Align::Free));
        assert_eq!(drop(24.0, 500.0), (Anchor::Free, Align::Left));
        assert_eq!(drop(25.0, 500.0), (Anchor::Free, Align::Free));
        assert_eq!(drop(1796.0, 500.0), (Anchor::Free, Align::Right));
        assert_eq!(drop(1795.0, 500.0), (Anchor::Free, Align::Free));
        assert_eq!(drop(886.0, 500.0), (Anchor::Free, Align::Center));
        assert_eq!(drop(885.0, 500.0), (Anchor::Free, Align::Free));
        assert_eq!(drop(12.0, 12.0), (Anchor::Top, Align::Left));
        assert_eq!(drop(1800.0, 20.0), (Anchor::Top, Align::Right));
        assert_eq!(drop(20.0, 980.0), (Anchor::Bottom, Align::Left));
        assert_eq!(drop(1808.0, 990.0), (Anchor::Bottom, Align::Right));
        assert_eq!(drop(920.0, 990.0), (Anchor::Bottom, Align::Center));
        // 24 logical px are 36 at 150%.
        let far = |x| snap(rect(x, 800.0, 150.0, 45.0), SECOND, false).align;
        assert_eq!((far(-2524.0), far(-2523.0)), (Align::Left, Align::Free));
    }

    #[test]
    fn saves_the_edge_it_snapped_to_and_the_center_otherwise() {
        let right = snap(rect(1800.0, 500.0, 100.0, 30.0), MAIN, true);
        assert_eq!(
            (right.x, right.y, right.locked),
            (1908.0 / 1920.0, 515.0 / 1032.0, true)
        );
        assert_eq!(snap(rect(5.0, 500.0, 100.0, 30.0), MAIN, false).x, 12.0 / 1920.0);
        assert_eq!(snap(rect(900.0, 500.0, 100.0, 30.0), MAIN, false).x, 0.5);
        // A free bar comes back exactly where it was dropped.
        let bar = rect(431.0, 287.0, 100.0, 30.0);
        let position = snap(bar, MAIN, false);
        assert_eq!(
            spot_for(
                MAIN,
                Layout {
                    position,
                    ..bottom_right()
                }
            )
            .bar,
            bar
        );
    }

    #[test]
    fn a_dragged_bar_follows_the_pointer_and_stays_on_the_screen() {
        let layout = bottom_right();
        // Taken 40 px from its left edge and 10 px from its top.
        let mut drag = Drag::new(vec![SECOND, MAIN], spot_for(MAIN, layout), (1848.0, 1000.0));
        drag.follow((1000.0, 500.0), layout);
        assert_eq!(drag.bar, rect(960.0, 490.0, 100.0, 30.0));
        drag.follow((1919.0, 1079.0), layout);
        assert_eq!(drag.bar, rect(1808.0, 990.0, 100.0, 30.0));
        drag.follow((0.0, 0.0), layout);
        assert_eq!(drag.bar, rect(12.0, 12.0, 100.0, 30.0));
        assert_eq!(drag.dropped(layout).screen, None);
    }

    #[test]
    fn a_drag_to_another_monitor_takes_the_dock_there() {
        let layout = bottom_right();
        let mut drag = Drag::new(vec![SECOND, MAIN], spot_for(MAIN, layout), (1848.0, 1000.0));
        drag.follow((-1000.0, 700.0), layout);
        // Its scale applies to the bar and to the place it is held by.
        assert_eq!(drag.bar, rect(-1060.0, 685.0, 150.0, 45.0));
        let dropped = drag.dropped(layout);
        assert_eq!((dropped.screen, dropped.position.anchor), (Some(0), Anchor::Free));
        // Between the monitors, it stays on the last one.
        drag.follow((-1000.0, 50.0), layout);
        assert_eq!(drag.bar.y, 190.0);

        // Back on the main one, which is only saved by its place when it was chosen that way.
        drag.follow((500.0, 500.0), layout);
        assert_eq!(drag.dropped(dropped).screen, None);
        let chosen = Layout {
            screen: Some(1),
            ..layout
        };
        assert_eq!(drag.dropped(chosen).screen, Some(1));
    }

    #[test]
    fn a_press_becomes_a_drag_after_5_logical_pixels() {
        assert!(!is_drag((10.0, 10.0), (14.9, 10.0), 1.0));
        assert!(is_drag((10.0, 10.0), (15.0, 10.0), 1.0));
        assert!(is_drag((10.0, 10.0), (7.0, 6.0), 1.0));
        assert!(!is_drag((10.0, 10.0), (17.0, 10.0), 1.5));
        assert!(is_drag((10.0, 10.0), (18.0, 10.0), 1.5));
    }

    #[test]
    fn a_locked_or_open_dock_ignores_a_press() {
        let press = |layout| {
            let mut asked = Asked { layout, press: None };
            asked.press(Some((1850.0, 1000.0)));
            asked.press
        };
        let free = bottom_right();
        assert_eq!(press(Some(free)), Some((1850.0, 1000.0)));
        let locked = Position {
            locked: true,
            ..free.position
        };
        assert_eq!(
            press(Some(Layout {
                position: locked,
                ..free
            })),
            None
        );
        assert_eq!(press(Some(Layout { open: true, ..free })), None);
        assert_eq!(press(None), None);
    }

    #[test]
    fn a_saved_position_that_makes_no_sense_becomes_the_default_and_keeps_its_lock() {
        let free = r#"{"anchor":"free","align":"left","x":0.1,"y":0.3,"locked":true}"#;
        let read_free = read(free);
        assert_eq!((read_free.anchor, read_free.align), (Anchor::Free, Align::Left));
        assert_eq!((read_free.x, read_free.y, read_free.locked), (0.1, 0.3, true));

        let locked = Position {
            locked: true,
            ..Position::default()
        };
        for (from, to) in [
            ("0.1", "1.1"),
            ("0.3", "-0.1"),
            ("0.1", "null"),
            ("\"free", "\"middle"),
            ("left", "up"),
        ] {
            assert_eq!(read(&free.replace(from, to)), locked, "{to}");
        }
        assert_eq!(read("null"), Position::default());
        assert_eq!(read(r#"{"locked":"yes"}"#), Position::default());
        // The page reads back what is saved.
        let json = serde_json::to_string(&Position::default()).unwrap();
        assert_eq!(
            json,
            r#"{"anchor":"bottom","align":"right","x":1.0,"y":1.0,"locked":false}"#
        );
    }
}
