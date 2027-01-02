//! The sessions of Codex, in a terminal or in its desktop app. Each one is a file, `sessions/YYYY/MM/DD/rollout-*.jsonl`:
//! its first line says where it runs, and the last turn that started or ended says whether it works. Titles are in
//! `session_index.jsonl`. Codex compresses old ones to `.jsonl.zst`, which are never under way and are skipped.

use std::collections::HashMap;
use std::fs::File;
use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};

use serde::{de::IgnoredAny, Deserialize};

use super::{
    clean_title, entries, git, is_id, lenient, modified_at, without_twins, Session, Source, Tail, RECENT_MS,
    TAIL,
};

/// A session that is resumed goes on in the file of the day it started, so more than today is looked at.
const DAYS: usize = 14;
/// The first line also has the instructions of the agent, which can be long.
const MAX_FIRST_LINE: u64 = 1024 * 1024;
const MAX_INDEX: u64 = 1024 * 1024;

#[derive(Deserialize)]
struct FirstLine {
    r#type: String,
    payload: Meta,
}

#[derive(Deserialize)]
struct Meta {
    id: String,
    #[serde(default, deserialize_with = "lenient")]
    cwd: Option<PathBuf>,
    #[serde(default, deserialize_with = "lenient")]
    git: Option<Git>,
    #[serde(default, deserialize_with = "lenient")]
    source: Option<Origin>,
    #[serde(default, deserialize_with = "lenient")]
    thread_source: Option<Origin>,
}

/// "cli", "vscode", "exec"... or an object such as `{"subagent": "review"}`, whose keys are enough.
#[derive(Deserialize)]
#[serde(untagged)]
enum Origin {
    Name(String),
    Kind(HashMap<String, IgnoredAny>),
}

#[derive(Deserialize)]
struct Git {
    #[serde(default, deserialize_with = "lenient")]
    branch: Option<String>,
    #[serde(default, deserialize_with = "lenient")]
    repository_url: Option<String>,
}

impl Meta {
    /// Another agent started it, or Codex itself, for its own needs.
    fn is_helper(&self) -> bool {
        let is_helper = |origin: &Origin| match origin {
            Origin::Name(name) => name.starts_with("subagent") || name.starts_with("internal"),
            Origin::Kind(kind) => kind.contains_key("subagent") || kind.contains_key("internal"),
        };
        [&self.source, &self.thread_source]
            .into_iter()
            .flatten()
            .any(is_helper)
    }
}

/// An event of a session. What it says is not read, only its kind.
#[derive(Deserialize)]
struct Event<'a> {
    r#type: &'a str,
    payload: Kind<'a>,
}

#[derive(Deserialize)]
struct Kind<'a> {
    r#type: &'a str,
}

#[derive(Deserialize)]
struct Title {
    id: String,
    thread_name: String,
}

pub fn read(home: &Path, now: i64) -> Vec<Session> {
    let mut sessions: Vec<Session> = recent_days(&home.join("sessions"))
        .iter()
        .flat_map(|day| entries(day))
        .filter_map(|file| from_rollout(&file.path(), now))
        .collect();
    if !sessions.is_empty() {
        let titles = titles(home);
        for session in &mut sessions {
            session.title = titles.get(&session.id).and_then(|title| clean_title(title));
        }
    }
    without_twins(sessions)
}

/// The last folders of days, from `YYYY/MM/DD`.
fn recent_days(sessions: &Path) -> Vec<PathBuf> {
    let latest_first = |dir: PathBuf| {
        let mut folders: Vec<PathBuf> = entries(&dir)
            .filter(|f| {
                f.file_name()
                    .to_str()
                    .is_some_and(|name| name.chars().all(|c| c.is_ascii_digit()))
            })
            .map(|f| f.path())
            .collect();
        folders.sort();
        folders.into_iter().rev()
    };
    latest_first(sessions.to_path_buf())
        .flat_map(latest_first)
        .flat_map(latest_first)
        .take(DAYS)
        .collect()
}

fn from_rollout(path: &Path, now: i64) -> Option<Session> {
    let name = path.file_name()?.to_str()?;
    if !name.starts_with("rollout-") || !name.ends_with(".jsonl") {
        return None;
    }
    let last_activity_at = modified_at(path).filter(|at| now - at < RECENT_MS)?;
    let meta = read_meta(path).filter(|meta| is_id(&meta.id) && !meta.is_helper())?;
    let checkout = meta.cwd.as_deref().and_then(git::checkout);
    let cwd = checkout.as_ref().and(meta.cwd);
    let (repo, branch) = checkout.map_or((None, None), |c| (c.repo, c.branch));
    let git = meta.git.as_ref();
    let tail = Tail::read(path, TAIL)?;
    let (model, effort) = turn_settings(path, &tail);
    Some(Session {
        source: Source::Codex,
        cwd,
        changes: None,
        id: meta.id,
        repo: repo.or_else(|| git::repo_of(git?.repository_url.as_deref()?))?,
        // The agent can have changed branch since the first line, and the checkout knows.
        branch: branch.or_else(|| git?.branch.clone()),
        title: None,
        model,
        effort,
        busy: Some(is_busy(&tail)),
        last_activity_at,
        pushed: false,
        pull_url: None,
        url: None,
    })
}

fn read_meta(path: &Path) -> Option<Meta> {
    let mut line = Vec::new();
    BufReader::new(File::open(path).ok()?.take(MAX_FIRST_LINE))
        .read_until(b'\n', &mut line)
        .ok()?;
    let first: FirstLine = serde_json::from_slice(&line).ok()?;
    (first.r#type == "session_meta").then_some(first.payload)
}

#[derive(Deserialize)]
struct Context<'a> {
    r#type: &'a str,
    payload: Settings<'a>,
}

#[derive(Deserialize)]
struct Settings<'a> {
    model: Option<&'a str>,
    effort: Option<&'a str>,
}

fn latest_settings(tail: &Tail) -> Option<(Option<String>, Option<String>)> {
    let settings = tail
        .lines::<Context>()
        .rev()
        .find(|line| line.r#type == "turn_context")?
        .payload;
    let model = settings.model.filter(|id| {
        (1..=96).contains(&id.len())
            && id
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"-_.:/".contains(&c))
    })?;
    let effort = settings.effort.filter(|level| {
        matches!(
            *level,
            "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max"
        )
    });
    Some((Some(model.into()), effort.map(str::to_owned)))
}

// A long tool result can push the turn context outside the usual activity window.
fn turn_settings(path: &Path, tail: &Tail) -> (Option<String>, Option<String>) {
    if let Some(settings) = latest_settings(tail) {
        return settings;
    }
    if tail.is_cut {
        return Tail::read(path, 8 * 1024 * 1024)
            .and_then(|older| latest_settings(&older))
            .unwrap_or_default();
    }
    (None, None)
}

fn is_busy(tail: &Tail) -> bool {
    let turn = tail
        .lines::<Event>()
        .rev()
        .filter(|event| event.r#type == "event_msg");
    let mut turn = turn.filter_map(|event| match event.payload.r#type {
        "task_started" | "turn_started" => Some(true),
        "task_complete" | "turn_complete" | "turn_aborted" => Some(false),
        _ => None,
    });
    // The end of a turn is among the last lines. When they have none, a long turn goes on, unless they are all there is.
    turn.next().unwrap_or(tail.is_cut)
}

/// The file only grows: the last name of a session is its title.
fn titles(home: &Path) -> HashMap<String, String> {
    let index = Tail::read(&home.join("session_index.jsonl"), MAX_INDEX);
    let titles = index.iter().flat_map(|index| index.lines::<Title>());
    titles.map(|title| (title.id, title.thread_name)).collect()
}

#[cfg(test)]
mod tests {
    use super::super::fixtures::{Fixture, MINUTE, NOW};
    use super::*;
    use std::fs;

    const DAY: &str = "home/sessions/2027/01/01";
    const CLI: &str = "0199aaaa-0000-7000-8000-000000000001";
    const DESKTOP: &str = "0199aaaa-0000-7000-8000-000000000002";

    fn file(n: u32) -> String {
        format!("{DAY}/rollout-2027-01-01T11-0{n}-00-0199aaaa-0000-7000-8000-00000000000{n}.jsonl")
    }

    /// 1 works in a terminal, 2 has finished in the desktop app, 3 is a sub-agent and 4 is outside of GitHub.
    fn fixture() -> Fixture {
        let fixture = Fixture::new("codex");
        for (n, minutes) in [(1, 1), (2, 5), (3, 1), (4, 1)] {
            fixture.age(&file(n), minutes);
        }
        fixture
    }

    #[test]
    fn sessions_of_the_terminal_and_of_the_desktop_app_are_read() {
        let fixture = fixture();
        let working = Session {
            source: Source::Codex,
            cwd: Some(fixture.path("work")),
            changes: None,
            id: CLI.into(),
            repo: "o/app".into(),
            branch: Some("debug".into()),
            title: Some("Retry backoff".into()),
            model: None,
            effort: None,
            busy: Some(true),
            last_activity_at: NOW - MINUTE,
            pushed: false,
            pull_url: None,
            url: None,
        };
        let finished = Session {
            id: DESKTOP.into(),
            cwd: None,
            // Its folder is gone: the first line of the session says where it was.
            repo: "o/site".into(),
            branch: Some("main".into()),
            title: None,
            model: None,
            effort: None,
            busy: Some(false),
            last_activity_at: NOW - 5 * MINUTE,
            ..working.clone()
        };
        assert_eq!(read(&fixture.home(), NOW), [working, finished]);
    }

    #[test]
    fn what_was_said_never_leaves_the_reader_and_nothing_is_written() {
        let fixture = fixture();
        let before = fixture.snapshot();
        let sent = serde_json::to_string(&read(&fixture.home(), NOW)).unwrap();
        assert!(!sent.contains("SECRET"), "{sent}");
        assert_eq!(fixture.snapshot(), before);
    }

    #[test]
    fn compressed_broken_and_old_files_are_skipped() {
        let fixture = fixture();
        fixture.write(
            &format!("{DAY}/rollout-2027-01-01T10-00-00-x.jsonl.zst"),
            "\u{28}\u{2}/",
        );
        for (n, text) in [
            (5, ""),
            (6, "{\"type\":\"session_meta\",\"payl"),
            (7, "{\"type\":\"session_meta\",\"payload\":{\"id\":7}}\n"),
            (
                8,
                "{\"type\":\"event_msg\",\"payload\":{\"id\":\"a\",\"type\":\"b\"}}\n",
            ),
        ] {
            fixture.write(&file(n), text);
            fixture.age(&file(n), 1);
        }
        assert_eq!(read(&fixture.home(), NOW).len(), 2);
        fixture.age(&file(1), 60);
        assert_eq!(read(&fixture.home(), NOW).len(), 1);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_a_session_or_to_a_day_is_not_followed() {
        for (link, left) in [(file(1), 1), (DAY.to_string(), 0)] {
            let fixture = fixture();
            fixture.link(&link);
            assert_eq!(read(&fixture.home(), NOW).len(), left, "{link}");
        }
    }

    #[test]
    fn settings_follow_the_last_turn_even_after_a_long_result() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("rollout.jsonl");
        let text = r#"{"type":"turn_context","payload":{"model":"old","effort":"high"}}
{"type":"turn_context","payload":{"model":"gpt-6.3-astra","effort":"medium"}}
{"type":"response_item","payload":{"model":"secret","effort":"low"}}
{"type":"turn_context","pay"#;
        std::fs::write(&path, text).unwrap();
        for size in [60, TAIL] {
            assert_eq!(
                turn_settings(&path, &Tail::read(&path, size).unwrap()),
                (Some("gpt-6.3-astra".into()), Some("medium".into()))
            );
        }
    }

    #[test]
    fn the_last_turn_says_whether_it_works() {
        let event = |kind: &str| format!("{{\"type\":\"event_msg\",\"payload\":{{\"type\":\"{kind}\"}}}}\n");
        let busy = |kinds: &[&str], is_cut| {
            let text: String = kinds.iter().map(|kind| event(kind)).collect();
            is_busy(&Tail {
                // The last line is being written.
                bytes: (text + "{\"type\":\"event_msg\",\"pay").into_bytes(),
                is_cut,
            })
        };
        assert!(busy(&["task_complete", "task_started", "token_count"], false));
        assert!(busy(&["turn_started"], false));
        for end in ["task_complete", "turn_complete", "turn_aborted"] {
            assert!(!busy(&["task_started", end, "token_count"], false), "{end}");
        }
        assert!(!busy(&["token_count"], false));
        assert!(busy(&["token_count"], true));
    }

    #[test]
    fn a_session_resumed_days_later_is_found_in_the_folder_of_its_first_day() {
        let fixture = fixture();
        let text = fs::read_to_string(fixture.path(&file(1))).unwrap();
        let old = "home/sessions/2026/12/20/rollout-2026-12-20T09-00-00-x.jsonl";
        fixture.write(old, &text.replace(CLI, "0199aaaa-0000-7000-8000-000000000009"));
        fixture.age(old, 2);
        assert_eq!(read(&fixture.home(), NOW).len(), 3);
        let days = recent_days(&fixture.path("home/sessions"));
        assert_eq!(
            days,
            [fixture.path(DAY), fixture.path("home/sessions/2026/12/20")]
        );
    }

    #[test]
    fn no_folder_is_no_session() {
        assert_eq!(read(Path::new("/nowhere/.codex"), NOW), []);
    }
}
