//! Places the dock on the screen, and tells the page when the pointer enters or leaves it.
//!
//! The window always keeps the size of the open panel, and lets clicks through around the closed bar.
//! Resizing it on every hover would make the content jump.

use std::cmp::Ordering;
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::Duration;

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State,
    WebviewWindow,
};

const PANEL_WIDTH: f64 = 416.0;
const PANEL_MAX_HEIGHT: f64 = 760.0;
/// Between the dock and the edges of the work area. The page draws it above or below the dock, as `--gap`.
const GAP: f64 = 12.0;
const TICK: Duration = Duration::from_millis(60);
const TICKS_PER_PLACEMENT: u32 = 25;
/// Long enough for the page to paint the dock hidden, before the bar changes place in the window.
const HIDE: Duration = Duration::from_millis(50);
/// macOS measures the desktop in points, and Windows in pixels. See `zoom`.
const IN_POINTS: bool = cfg!(target_os = "macos");

/// What turns pixels counted at one scale into pixels counted at another. On Windows a pixel is the same everywhere. On
/// macOS, Tauri multiplies points by a scale that depends on what it is asked: the one of the main screen for the
/// pointer, of the window for its place, and of each screen for its own. Here all of them follow the screen of the dock.
fn zoom(in_points: bool, from: f64, to: f64) -> f64 {
    if in_points {
        to / from
    } else {
        1.0
    }
}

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

#[derive(Clone, Copy, Debug, Default, PartialEq)]
enum Anchor {
    Top,
    #[default]
    Bottom,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
enum Align {
    Left,
    #[default]
    Right,
}

/// One of the four corners the settings offer. See `position.ts`.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Position {
    anchor: Anchor,
    align: Align,
}

/// Where the bar is until a corner is chosen. The dev build takes the other side, so that it does not cover the stable
/// app when both run. `homePlace` in `position.ts` does the same.
fn home_for(dev: bool) -> Position {
    Position {
        anchor: Anchor::Bottom,
        align: if dev { Align::Left } else { Align::Right },
    }
}

/// The corner nearest to a saved position. When the bar could be dragged, a side could also be `free`, at a fraction of
/// the work area. The center of the top edge was a place too, and now gives way to the bottom right. `parsePosition`
/// in `position.ts` does the same.
fn preset(saved: &Value) -> Option<Position> {
    // Only a free side needs its fraction, but a wrong one never makes sense.
    let fraction = |key: &str| match saved.get(key) {
        None => Some(None),
        Some(v) => v.as_f64().filter(|v| (0.0..=1.0).contains(v)).map(Some),
    };
    let (x, y) = (fraction("x")?, fraction("y")?);
    let anchor = match saved["anchor"].as_str()? {
        "top" => Anchor::Top,
        "bottom" => Anchor::Bottom,
        "free" if y? < 0.5 => Anchor::Top,
        "free" => Anchor::Bottom,
        _ => return None,
    };
    let align = match (saved["align"].as_str()?, anchor) {
        ("left", _) => Align::Left,
        ("right", _) => Align::Right,
        ("free", Anchor::Top) if (0.25..=0.75).contains(&x?) => return None,
        ("free", _) if x? < 0.5 => Align::Left,
        ("free", _) => Align::Right,
        _ => return None,
    };
    Some(Position { anchor, align })
}

/// Never fails. None, for the default place of the build, when nothing was saved. A place that makes no sense becomes the
/// bottom right, in both builds.
fn read_position<'de, D: Deserializer<'de>>(from: D) -> Result<Option<Position>, D::Error> {
    let saved = Value::deserialize(from)?;
    let is_saved = saved.is_object() || saved.is_array();
    Ok(is_saved.then(|| preset(&saved).unwrap_or_default()))
}

/// What the page last asked for. Sizes are in logical pixels, outline included.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    /// Position in the list of screens from left to right. The main one when absent or unplugged.
    screen: Option<usize>,
    #[serde(default, deserialize_with = "read_position")]
    position: Option<Position>,
    open: bool,
    bar_width: f64,
    bar_height: f64,
    panel_width: f64,
    panel_height: f64,
}

#[derive(Default)]
pub struct Dock {
    /// None until the page has measured itself.
    asked: Mutex<Option<Layout>>,
    changed: Condvar,
}

impl Dock {
    fn asked(&self) -> MutexGuard<'_, Option<Layout>> {
        self.asked.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Until the next tick, or until the page asks for something.
    fn wait(&self) -> Option<Layout> {
        let (asked, _) = self
            .changed
            .wait_timeout(self.asked(), TICK)
            .unwrap_or_else(|e| e.into_inner());
        *asked
    }
}

#[tauri::command]
pub fn dock_layout(dock: State<'_, Dock>, layout: Layout) {
    *dock.asked() = Some(layout);
    dock.changed.notify_one();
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
    /// Where the bar is along the panel: 0 at its left edge, 1 at its right edge.
    pivot: f64,
}

/// `home` is the place of a bar that was given none.
fn spot_for(screen: Screen, layout: Layout, home: Position) -> Spot {
    let px = |v: f64| screen.px(v);
    let (work, gap) = (screen.work, px(GAP));
    let Position { anchor, align } = layout.position.unwrap_or(home);
    let up = anchor == Anchor::Bottom;
    let pivot = match align {
        Align::Left => 0.0,
        Align::Right => 1.0,
    };
    // The bar and the panel are placed the same way, so the panel and the window stay still when the bar changes size.
    let place = |width: f64, height: f64| {
        Rect {
            x: work.x + (work.width - width) * pivot,
            y: if up { work.bottom() } else { work.y },
            width,
            height,
        }
        .inside(work, gap)
    };
    let bar = place(px(layout.bar_width), px(layout.bar_height));
    let panel = place(px(layout.panel_width), 0.0);

    let window_width = px(PANEL_WIDTH);
    let window_height = gap + px(PANEL_MAX_HEIGHT).min(work.height - 2.0 * gap);
    Spot {
        screen,
        window: Rect {
            x: (panel.x - (window_width - panel.width) / 2.0).round(),
            y: if up { work.bottom() - window_height } else { work.y },
            width: window_width,
            height: window_height,
        },
        bar,
        panel: (panel.x, panel.width),
        up,
        pivot,
    }
}

/// The part of the window that reacts to the pointer. It reaches the edge the bar is anchored to, so that throwing the
/// pointer against it works.
fn live_rect(spot: Spot, layout: Layout) -> Rect {
    let gap = spot.screen.px(GAP);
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
            spot.bar.y - gap
        },
        width,
        height: height + gap,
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
    let place = |m: &tauri::Monitor| {
        let zoom = zoom(IN_POINTS, m.scale_factor(), 1.0);
        (f64::from(m.position().x) * zoom, f64::from(m.position().y) * zoom)
    };
    monitors.sort_by(|a, b| place(a).partial_cmp(&place(b)).unwrap_or(Ordering::Equal));
    let screen = |m: &tauri::Monitor| Screen {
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

fn is_at(window: &WebviewWindow, rect: Rect, scale: f64) -> bool {
    let (Ok(at), Ok(size), Ok(own)) = (
        window.outer_position(),
        window.inner_size(),
        window.scale_factor(),
    ) else {
        return true;
    };
    let zoom = zoom(IN_POINTS, own, scale);
    (f64::from(at.x) * zoom, f64::from(at.y) * zoom) == (rect.x, rect.y)
        && (f64::from(size.width) * zoom, f64::from(size.height) * zoom) == (rect.width, rect.height)
}

/// `scale` is the one of the screen that `rect` is on, which the window may not have reached yet.
fn move_to(window: &WebviewWindow, rect: Rect, scale: f64) {
    if IN_POINTS {
        // The size first: macOS may resize from the bottom edge, and the place is the one of the top edge.
        let _ = window.set_size(LogicalSize::new(rect.width / scale, rect.height / scale));
        let _ = window.set_position(LogicalPosition::new(rect.x / scale, rect.y / scale));
    } else {
        let _ = window.set_position(PhysicalPosition::new(rect.x as i32, rect.y as i32));
        let _ = window.set_size(PhysicalSize::new(rect.width as u32, rect.height as u32));
    }
}

/// Tells the page where the bar is in the window. See `usePlacement.ts`.
#[derive(Clone, Serialize)]
struct Placed {
    up: bool,
    pivot: f64,
    shown: bool,
}

/// Puts the window at its new spot. A bar that changes place inside the window is hidden meanwhile: the window and the
/// page never move in the same frame, and the bar would flash at the wrong place.
fn settle(window: &WebviewWindow, old: Option<Spot>, new: Spot) {
    let mut placed = Placed {
        up: new.up,
        pivot: new.pivot,
        shown: false,
    };
    if old.map(|o| (o.up, o.pivot)) != Some((new.up, new.pivot)) {
        let _ = window.emit("dock:placed", placed.clone());
        std::thread::sleep(HIDE);
    }
    if !is_at(window, new.window, new.screen.scale) {
        move_to(window, new.window, new.screen.scale);
    }
    placed.shown = true;
    let _ = window.emit("dock:placed", placed);
}

/// Follows the pointer, and the screen when its size, scale or taskbar changes.
pub fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        let dock = app.state::<Dock>();
        let home = home_for(crate::is_dev(&app.config().identifier));
        let mut seen: Option<Layout> = None;
        let mut placed: Option<Spot> = None;
        let mut main_scale = 1.0;
        let mut inside = None;
        let mut tick = 0;
        loop {
            let (Some(layout), Ok(pointer)) = (dock.wait(), app.cursor_position()) else {
                continue;
            };
            tick = (tick + 1) % TICKS_PER_PLACEMENT;
            let changed = seen != Some(layout);
            if changed || tick == 0 {
                let screens = screens(&window);
                if let Some(screen) = chosen(&screens, layout.screen) {
                    main_scale = chosen(&screens, None).map_or(screen.scale, |main| main.scale);
                    let wanted = spot_for(screen, layout, home);
                    settle(&window, placed, wanted);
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
            let zoom = zoom(IN_POINTS, main_scale, spot.screen.scale);
            let now = live_rect(spot, layout).contains((pointer.x * zoom, pointer.y * zoom));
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
        work: rect(0.0, 0.0, 1920.0, 1032.0),
        scale: 1.0,
        main: true,
    };
    /// On its left and a little lower, at 150%, with the taskbar at the top.
    const SECOND: Screen = Screen {
        work: rect(-2560.0, 172.0, 2560.0, 1368.0),
        scale: 1.5,
        main: false,
    };

    const BOTTOM_RIGHT: Position = place(Anchor::Bottom, Align::Right);
    const BOTTOM_LEFT: Position = place(Anchor::Bottom, Align::Left);
    const TOP_RIGHT: Position = place(Anchor::Top, Align::Right);
    const TOP_LEFT: Position = place(Anchor::Top, Align::Left);
    const PRESETS: [Position; 4] = [BOTTOM_RIGHT, BOTTOM_LEFT, TOP_RIGHT, TOP_LEFT];

    const fn place(anchor: Anchor, align: Align) -> Position {
        Position { anchor, align }
    }

    /// For the layouts that have a place, which the default one never changes.
    fn spot(screen: Screen, layout: Layout) -> Spot {
        assert!(layout.position.is_some());
        spot_for(screen, layout, home_for(false))
    }

    fn at(position: Position) -> Layout {
        Layout {
            screen: None,
            position: Some(position),
            open: false,
            bar_width: 100.0,
            bar_height: 30.0,
            panel_width: 396.0,
            panel_height: 400.0,
        }
    }

    /// The open panel, without the gap that also reacts.
    fn panel(screen: Screen, layout: Layout) -> Rect {
        let layout = Layout { open: true, ..layout };
        let spot = spot(screen, layout);
        let (live, gap) = (live_rect(spot, layout), screen.px(GAP));
        Rect {
            y: if spot.up { live.y } else { live.y + gap },
            height: live.height - gap,
            ..live
        }
    }

    fn read(position: &str) -> Option<Position> {
        let sizes = r#""open":false,"barWidth":1,"barHeight":1,"panelWidth":1,"panelHeight":1"#;
        let json = format!(r#"{{"screen":null,"position":{position},{sizes}}}"#);
        serde_json::from_str::<Layout>(&json).unwrap().position
    }

    #[test]
    fn sits_at_the_bottom_right_by_default() {
        let unset = Layout {
            position: None,
            ..at(TOP_LEFT)
        };
        let spot = spot_for(MAIN, unset, home_for(false));
        // 12 px from the right edge, and 12 px above the taskbar.
        assert_eq!(spot.bar, rect(1808.0, 990.0, 100.0, 30.0));
        // The window has the size of the open panel, 10 px of air on each side of it, and ends with the work area.
        assert_eq!(spot.window, rect(1502.0, 260.0, 416.0, 772.0));
    }

    #[test]
    fn the_dev_build_sits_at_the_bottom_left_until_a_corner_is_chosen() {
        assert_eq!((home_for(false), home_for(true)), (BOTTOM_RIGHT, BOTTOM_LEFT));
        let unset = Layout {
            position: read("null"),
            ..at(TOP_RIGHT)
        };
        for screen in [MAIN, SECOND] {
            let dev = spot_for(screen, unset, home_for(true));
            assert_eq!(dev, spot(screen, at(BOTTOM_LEFT)));
            // Both open at once: neither panel reaches the other.
            let stable = spot_for(screen, unset, home_for(false));
            assert!(dev.panel.0 + dev.panel.1 < stable.panel.0);
            // A chosen corner is the same one in both builds.
            for position in PRESETS {
                let chosen = at(position);
                assert_eq!(spot_for(screen, chosen, home_for(true)), spot(screen, chosen));
            }
        }
    }

    #[test]
    fn each_preset_has_its_place_and_opens_toward_the_free_space() {
        for (position, bar, up, pivot, open) in [
            (BOTTOM_RIGHT, (1808.0, 990.0), true, 1.0, (1512.0, 620.0)),
            (BOTTOM_LEFT, (12.0, 990.0), true, 0.0, (12.0, 620.0)),
            (TOP_RIGHT, (1808.0, 12.0), false, 1.0, (1512.0, 12.0)),
            (TOP_LEFT, (12.0, 12.0), false, 0.0, (12.0, 12.0)),
        ] {
            let spot = spot(MAIN, at(position));
            assert_eq!(spot.bar, rect(bar.0, bar.1, 100.0, 30.0), "{position:?}");
            assert_eq!((spot.up, spot.pivot), (up, pivot), "{position:?}");
            let opened = panel(MAIN, at(position));
            assert_eq!(opened, rect(open.0, open.1, 396.0, 400.0), "{position:?}");
        }
    }

    #[test]
    fn each_preset_follows_the_scale_and_the_corner_of_a_second_screen() {
        // 12 px are 18 at 150%.
        for (position, bar, up, pivot, open) in [
            (BOTTOM_RIGHT, (-168.0, 1477.0), true, 1.0, (-612.0, 922.0)),
            (BOTTOM_LEFT, (-2542.0, 1477.0), true, 0.0, (-2542.0, 922.0)),
            (TOP_RIGHT, (-168.0, 190.0), false, 1.0, (-612.0, 190.0)),
            (TOP_LEFT, (-2542.0, 190.0), false, 0.0, (-2542.0, 190.0)),
        ] {
            let spot = spot(SECOND, at(position));
            assert_eq!(spot.bar, rect(bar.0, bar.1, 150.0, 45.0), "{position:?}");
            assert_eq!((spot.up, spot.pivot), (up, pivot), "{position:?}");
            let opened = panel(SECOND, at(position));
            assert_eq!(opened, rect(open.0, open.1, 594.0, 600.0), "{position:?}");
        }
        let window = |position| spot(SECOND, at(position)).window;
        assert_eq!(window(BOTTOM_RIGHT), rect(-627.0, 382.0, 624.0, 1158.0));
        assert_eq!(window(TOP_LEFT), rect(-2557.0, 172.0, 624.0, 1158.0));
    }

    #[test]
    fn never_covers_a_taskbar_on_any_side() {
        for work in [
            rect(0.0, 0.0, 1920.0, 1032.0),
            rect(0.0, 48.0, 1920.0, 1032.0),
            rect(60.0, 0.0, 1860.0, 1080.0),
            rect(0.0, 0.0, 1860.0, 1080.0),
        ] {
            for position in PRESETS {
                let bar = spot(Screen { work, ..MAIN }, at(position)).bar;
                match position.anchor {
                    Anchor::Top => assert_eq!(bar.y, work.y + 12.0),
                    Anchor::Bottom => assert_eq!(bar.bottom(), work.bottom() - 12.0),
                }
                match position.align {
                    Align::Left => assert_eq!(bar.x, work.x + 12.0),
                    Align::Right => assert_eq!(bar.right(), work.right() - 12.0),
                }
            }
        }
    }

    #[test]
    fn the_panel_stays_inside_a_small_work_area() {
        // Lower than the tallest panel, and hardly wider than one.
        let small = Screen {
            work: rect(0.0, 48.0, 440.0, 600.0),
            ..MAIN
        };
        for position in PRESETS {
            let layout = Layout {
                panel_height: 5000.0,
                ..at(position)
            };
            let open = panel(small, layout);
            assert_eq!((open.y, open.bottom()), (60.0, 636.0), "{position:?}");
            assert!(open.x >= 12.0 && open.right() <= 428.0, "{position:?}");
            // And never beyond the 760 px that fit in the window.
            assert_eq!(panel(MAIN, layout).height, 760.0, "{position:?}");
        }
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
    fn the_bar_keeps_its_side_and_the_window_stays_still_when_its_size_changes() {
        for screen in [MAIN, SECOND] {
            for position in PRESETS {
                let edge = |bar: Rect| match position.align {
                    Align::Left => bar.x,
                    Align::Right => bar.right(),
                };
                let usual = spot(screen, at(position));
                for (bar_width, bar_height) in [(72.0, 24.0), (102.0, 30.0), (236.0, 30.0)] {
                    let layout = Layout {
                        bar_width,
                        bar_height,
                        ..at(position)
                    };
                    let other = spot(screen, layout);
                    assert_eq!(edge(other.bar), edge(usual.bar), "{position:?}");
                    assert_eq!(live_rect(other, layout).width, screen.px(bar_width));
                    assert_eq!((other.window, other.panel), (usual.window, usual.panel));
                }
            }
        }
    }

    #[test]
    fn the_pointer_of_a_mac_is_read_at_the_scale_of_the_screen_of_the_dock() {
        // A Retina MacBook, 1512 points wide, with a plain 1920 × 1080 screen on its right. The menu bar has 25 points.
        let plain = Screen {
            work: rect(1512.0, 25.0, 1920.0, 1055.0),
            scale: 1.0,
            main: false,
        };
        let layout = at(BOTTOM_RIGHT);
        let live = live_rect(spot(plain, layout), layout);
        // In points, the middle of the bar. Tauri gives the pointer in the pixels of the MacBook: twice that.
        let pointer = (3370.0 * 2.0, 1053.0 * 2.0);
        let on_dock = |zoom: f64| live.contains((pointer.0 * zoom, pointer.1 * zoom));
        assert!(on_dock(zoom(true, 2.0, plain.scale)));
        assert!(!on_dock(1.0));

        // And the other way around, when the plain screen is the main one.
        let retina = Screen {
            work: rect(3840.0, 50.0, 3024.0, 1800.0),
            scale: 2.0,
            main: false,
        };
        let live = live_rect(spot(retina, layout), layout);
        // The same place in points is (1920 + 1512 - 12 - 50, 25 + 900 - 12 - 15).
        let zoom_in = zoom(true, 1.0, retina.scale);
        assert!(live.contains((3370.0 * zoom_in, 898.0 * zoom_in)));

        // On Windows, every screen counts the same pixels.
        assert_eq!(zoom(false, 2.0, 1.0), 1.0);
    }

    #[test]
    fn only_the_bar_reacts_while_closed() {
        let live = |position| live_rect(spot(MAIN, at(position)), at(position));
        // Down to the taskbar, and not a pixel around the capsule.
        let bottom = live(BOTTOM_RIGHT);
        assert_eq!(bottom, rect(1808.0, 990.0, 100.0, 42.0));
        assert!(bottom.contains((1850.0, 1031.0)));
        assert!(!bottom.contains((1807.0, 1000.0)));
        assert!(!bottom.contains((1908.0, 1000.0)));
        assert!(!bottom.contains((1850.0, 989.0)));
        assert_eq!(live(TOP_LEFT), rect(12.0, 0.0, 100.0, 42.0));
    }

    #[test]
    fn the_open_panel_reacts_up_to_the_edge_it_is_anchored_to() {
        let live = |position| {
            let layout = Layout {
                open: true,
                ..at(position)
            };
            live_rect(spot(MAIN, layout), layout)
        };
        assert_eq!(live(BOTTOM_RIGHT), rect(1512.0, 620.0, 396.0, 412.0));
        assert_eq!(live(TOP_LEFT), rect(12.0, 0.0, 396.0, 412.0));
    }

    #[test]
    fn a_position_from_the_draggable_version_becomes_the_nearest_preset() {
        let saved = |anchor: &str, align: &str, x: f64, y: f64| {
            read(&format!(
                r#"{{"anchor":"{anchor}","align":"{align}","x":{x},"y":{y}}}"#
            ))
        };
        for (anchor, align, x, y, preset) in [
            // Its fractions do not matter when no side is free.
            ("bottom", "right", 0.1, 0.1, BOTTOM_RIGHT),
            ("bottom", "left", 0.9, 0.1, BOTTOM_LEFT),
            ("top", "right", 0.1, 0.9, TOP_RIGHT),
            ("top", "left", 0.9, 0.9, TOP_LEFT),
            // The center of an edge is no longer a place.
            ("top", "center", 0.1, 0.9, BOTTOM_RIGHT),
            ("bottom", "center", 0.1, 0.1, BOTTOM_RIGHT),
            // Free along the bottom or the top edge.
            ("bottom", "free", 0.49, 1.0, BOTTOM_LEFT),
            ("bottom", "free", 0.5, 1.0, BOTTOM_RIGHT),
            ("top", "free", 0.24, 0.0, TOP_LEFT),
            ("top", "free", 0.25, 0.0, BOTTOM_RIGHT),
            ("top", "free", 0.75, 0.0, BOTTOM_RIGHT),
            ("top", "free", 0.76, 0.0, TOP_RIGHT),
            // Free along the left or the right edge, or down the center.
            ("free", "left", 0.0, 0.49, TOP_LEFT),
            ("free", "left", 0.0, 0.5, BOTTOM_LEFT),
            ("free", "right", 1.0, 0.49, TOP_RIGHT),
            ("free", "right", 1.0, 0.5, BOTTOM_RIGHT),
            ("free", "center", 0.5, 0.49, BOTTOM_RIGHT),
            ("free", "center", 0.5, 0.5, BOTTOM_RIGHT),
            // Free both ways.
            ("free", "free", 0.24, 0.49, TOP_LEFT),
            ("free", "free", 0.25, 0.49, BOTTOM_RIGHT),
            ("free", "free", 0.75, 0.0, BOTTOM_RIGHT),
            ("free", "free", 0.76, 0.49, TOP_RIGHT),
            ("free", "free", 0.49, 0.5, BOTTOM_LEFT),
            ("free", "free", 0.5, 1.0, BOTTOM_RIGHT),
        ] {
            assert_eq!(
                saved(anchor, align, x, y),
                Some(preset),
                "{anchor} {align} {x} {y}"
            );
        }
    }

    #[test]
    fn a_preset_comes_back_as_it_was_with_or_without_the_old_lock() {
        for (sides, preset) in [
            (r#""anchor":"bottom","align":"right""#, BOTTOM_RIGHT),
            (r#""anchor":"bottom","align":"left""#, BOTTOM_LEFT),
            (r#""anchor":"top","align":"right""#, TOP_RIGHT),
            (r#""anchor":"top","align":"left""#, TOP_LEFT),
        ] {
            assert_eq!(read(&format!("{{{sides}}}")), Some(preset));
            for locked in ["true", "false", "\"yes\""] {
                let old = format!(r#"{{{sides},"x":1,"y":0,"locked":{locked}}}"#);
                assert_eq!(read(&old), Some(preset), "{old}");
            }
        }
    }

    #[test]
    fn a_saved_top_center_becomes_the_bottom_right() {
        for more in ["", r#","x":0.5,"y":0"#, r#","x":0.1,"y":0.1,"locked":true"#] {
            let old = format!(r#"{{"anchor":"top","align":"center"{more}}}"#);
            assert_eq!(read(&old), Some(BOTTOM_RIGHT), "{old}");
        }
    }

    #[test]
    fn nothing_saved_is_the_default_place_of_the_build() {
        for nothing in ["null", "7", "\"top\""] {
            assert_eq!(read(nothing), None, "{nothing}");
        }
    }

    #[test]
    fn a_position_that_makes_no_sense_becomes_the_bottom_right() {
        for empty in ["[]", "{}", r#"{"locked":true}"#] {
            assert_eq!(read(empty), Some(BOTTOM_RIGHT), "{empty}");
        }
        // One wrong thing is enough, even on a side that would not read it.
        let saved = r#"{"anchor":"top","align":"left","x":0.1,"y":0.3,"locked":true}"#;
        assert_eq!(read(saved), Some(TOP_LEFT));
        for (from, to) in [
            ("0.1", "1.1"),
            ("0.1", "null"),
            ("0.3", "-0.1"),
            ("0.3", "\"0.3\""),
            ("\"top\"", "\"middle\""),
            ("\"top\"", "null"),
            ("\"left\"", "\"up\""),
            ("\"left\"", "1"),
        ] {
            assert_eq!(read(&saved.replace(from, to)), Some(BOTTOM_RIGHT), "{to}");
        }
        // A free side is nowhere without its fraction.
        assert_eq!(
            read(r#"{"anchor":"free","align":"left","x":0.1}"#),
            Some(BOTTOM_RIGHT)
        );
        assert_eq!(
            read(r#"{"anchor":"top","align":"free","y":0.1}"#),
            Some(BOTTOM_RIGHT)
        );
    }
}
