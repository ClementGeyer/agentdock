//! The sessions of Claude Code, in a terminal or in the Code tab of Claude desktop, which share their files:
//! - `sessions/<pid>.json`, one for each session that runs. A crash leaves it behind, so its process has to be there.
//! - `projects/<project>/<session>.jsonl`, the transcript. Only its metadata is read, when the first one lacks some.
//!
//! Neither format is documented, so any field can be missing. `*.key` files sit next to them and are never opened.

use std::ffi::OsStr;
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};

use super::{
    clean_title, entries, git, is_id, lenient, modified_at, read_time, without_twins, Session, Source, Tail,
    RECENT_MS, TAIL,
};

/// Far more than what such a file holds.
const MAX_ENTRY: u64 = 64 * 1024;
/// The clock of a process and the one of its session are not read at the same time.
const START_SLACK_MS: i64 = 10_000;

#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Entry {
    #[serde(deserialize_with = "lenient")]
    session_id: Option<String>,
    #[serde(deserialize_with = "lenient")]
    cwd: Option<PathBuf>,
    #[serde(deserialize_with = "lenient")]
    name: Option<String>,
    #[serde(deserialize_with = "lenient")]
    status: Option<String>,
    #[serde(deserialize_with = "read_time")]
    status_updated_at: Option<i64>,
    #[serde(deserialize_with = "read_time")]
    updated_at: Option<i64>,
    #[serde(deserialize_with = "read_time")]
    started_at: Option<i64>,
}

/// What a line of a transcript may say. What was said in the session is in none of these fields, so it is skipped.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Line {
    #[serde(deserialize_with = "lenient")]
    message: Option<Message>,
    #[serde(deserialize_with = "lenient")]
    effort: Option<String>,
    #[serde(deserialize_with = "lenient")]
    cwd: Option<PathBuf>,
    #[serde(deserialize_with = "lenient")]
    git_branch: Option<String>,
    #[serde(deserialize_with = "lenient")]
    custom_title: Option<String>,
    #[serde(deserialize_with = "lenient")]
    ai_title: Option<String>,
    /// The line of a sub-agent.
    #[serde(deserialize_with = "lenient")]
    is_sidechain: Option<bool>,
}

#[derive(Deserialize)]
struct Message {
    model: String,
}

/// The latest value of each field.
fn read_transcript(path: &Path) -> Line {
    let mut known = Line::default();
    for line in Tail::read(path, TAIL)
        .iter()
        .flat_map(|tail| tail.lines::<Line>())
    {
        known = Line {
            message: line
                .message
                .filter(|m| m.model.len() <= 96 && m.model.starts_with("claude-"))
                .or(known.message),
            effort: line
                .effort
                .filter(|s| matches!(s.as_str(), "low" | "medium" | "high" | "xhigh" | "max"))
                .or(known.effort),
            cwd: line.cwd.or(known.cwd),
            git_branch: line.git_branch.or(known.git_branch),
            custom_title: line.custom_title.or(known.custom_title),
            ai_title: line.ai_title.or(known.ai_title),
            is_sidechain: line.is_sidechain.or(known.is_sidechain),
        };
    }
    known
}

/// Is a process still the one that started a session, in milliseconds? The system gives the id of an old one to another.
pub fn is_alive(pid: u32, started_at: Option<i64>) -> bool {
    let pid = Pid::from_u32(pid);
    // A system that cannot tell leaves it to the file.
    let Ok(mut system) = System::new() else {
        return true;
    };
    system.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[pid]),
        true,
        ProcessRefreshKind::nothing(),
    );
    system.process(pid).is_some_and(|process| {
        let born = process.start_time() as i64 * 1000;
        started_at.is_none_or(|at| born <= at + START_SLACK_MS)
    })
}

/// The process that a file of `sessions/` is about. None for any other file, and above all for the keys.
fn pid_of(path: &Path) -> Option<u32> {
    let name = path.file_name().and_then(OsStr::to_str)?;
    name.strip_suffix(".json")?.parse().ok()
}

pub fn read(home: &Path, now: i64, is_alive: impl Fn(u32, Option<i64>) -> bool) -> Vec<Session> {
    let files = match fs::read_dir(home.join("sessions")) {
        Ok(files) => files,
        // Earlier versions do not say which sessions run: the ones whose transcript just moved.
        Err(e) if e.kind() == ErrorKind::NotFound => return without_twins(from_transcripts(home, now)),
        Err(_) => return Vec::new(),
    };
    let sessions = files.flatten().filter_map(|file| {
        let path = file.path();
        let pid = pid_of(&path).filter(|_| file.file_type().is_ok_and(|t| t.is_file()))?;
        let tail = Tail::read(&path, MAX_ENTRY).filter(|tail| !tail.is_cut)?;
        // Some of these files end with a brace too many, so only the first value counts.
        let entry: Entry = serde_json::Deserializer::from_slice(&tail.bytes)
            .into_iter()
            .next()?
            .ok()?;
        if !is_alive(pid, entry.started_at) {
            return None;
        }
        from_entry(home, entry)
    });
    without_twins(sessions.collect())
}

fn from_entry(home: &Path, entry: Entry) -> Option<Session> {
    let id = entry.session_id.filter(|id| is_id(id))?;
    let transcript = transcript_of(home, &id);
    let mut checkout = entry.cwd.as_deref().and_then(git::checkout);
    let line = transcript.as_deref().map(read_transcript).unwrap_or_default();
    let cwd = if checkout.is_some() {
        entry.cwd
    } else {
        line.cwd.clone()
    };
    if checkout.is_none() {
        checkout = line.cwd.as_deref().and_then(git::checkout);
    }
    let checkout = checkout?;
    // `updated_at` may move without any work, so it only counts when nothing else tells.
    let moved = entry
        .status_updated_at
        .max(transcript.as_deref().and_then(modified_at));
    let last_activity_at = moved.or(entry.updated_at).or(entry.started_at)?;
    Some(Session {
        source: Source::Claude,
        cwd,
        changes: None,
        id,
        repo: checkout.repo?,
        branch: checkout.branch.or(branch_in(line.git_branch)),
        title: [entry.name, line.custom_title, line.ai_title]
            .iter()
            .flatten()
            .find_map(|title| clean_title(title)),
        model: line.message.map(|m| m.model),
        effort: line.effort,
        busy: match entry.status.as_deref() {
            Some("busy") => Some(true),
            Some("idle" | "waiting") => Some(false),
            // Such as "shell", or what a later version says.
            _ => None,
        },
        last_activity_at,
        pushed: false,
        pull_url: None,
        url: None,
    })
}

/// A transcript says "HEAD" when no branch is checked out.
fn branch_in(transcript: Option<String>) -> Option<String> {
    transcript.filter(|branch| !branch.is_empty() && branch != "HEAD")
}

fn projects(home: &Path) -> impl Iterator<Item = PathBuf> {
    entries(&home.join("projects")).map(|folder| folder.path())
}

/// The name of a project folder is made from its path, in a way that can change: all of them are looked in.
fn transcript_of(home: &Path, id: &str) -> Option<PathBuf> {
    projects(home)
        .map(|project| project.join(format!("{id}.jsonl")))
        .find(|path| fs::symlink_metadata(path).is_ok_and(|file| file.is_file()))
}

fn from_transcripts(home: &Path, now: i64) -> Vec<Session> {
    let files = projects(home).flat_map(|project| entries(&project));
    let read = |path: PathBuf| {
        let id = path.file_name()?.to_str()?.strip_suffix(".jsonl")?.to_string();
        let last_activity_at = modified_at(&path).filter(|at| now - at < RECENT_MS)?;
        if !is_id(&id) || id.starts_with("agent-") {
            return None;
        }
        let line = read_transcript(&path);
        let checkout = git::checkout(line.cwd.as_deref()?)?;
        (line.is_sidechain != Some(true)).then_some(())?;
        Some(Session {
            source: Source::Claude,
            cwd: line.cwd,
            changes: None,
            id,
            repo: checkout.repo?,
            branch: checkout.branch.or(branch_in(line.git_branch)),
            title: [line.custom_title, line.ai_title]
                .iter()
                .flatten()
                .find_map(|title| clean_title(title)),
            model: line.message.map(|m| m.model),
            effort: line.effort,
            busy: None,
            last_activity_at,
            pushed: false,
            pull_url: None,
            url: None,
        })
    };
    files.filter_map(|file| read(file.path())).collect()
}

#[cfg(test)]
mod tests {
    use super::super::fixtures::{Fixture, MINUTE, NOW};
    use super::*;

    const BUSY: &str = "11111111-1111-4111-8111-111111111111";
    const IDLE: &str = "22222222-2222-4222-8222-222222222222";
    const TRANSCRIPT: &str = "home/projects/-work/11111111-1111-4111-8111-111111111111.jsonl";

    /// The process of 300.json is gone.
    fn running(pid: u32, _: Option<i64>) -> bool {
        pid != 300
    }

    fn fixture() -> Fixture {
        let fixture = Fixture::new("claude");
        fixture.age(TRANSCRIPT, 1);
        fixture
    }

    #[test]
    fn running_sessions_are_read_and_the_ones_of_a_dead_process_are_not() {
        let fixture = fixture();
        let sessions = read(&fixture.home(), NOW, running);
        let common = Session {
            source: Source::Claude,
            cwd: Some(fixture.path("work")),
            changes: None,
            id: BUSY.into(),
            repo: "o/app".into(),
            branch: Some("debug".into()),
            title: Some("Player subtitles".into()),
            model: None,
            effort: None,
            busy: Some(true),
            last_activity_at: NOW - MINUTE,
            pushed: false,
            pull_url: None,
            url: None,
        };
        let idle = Session {
            id: IDLE.into(),
            title: Some("Poster sizes".into()),
            model: None,
            effort: None,
            busy: Some(false),
            last_activity_at: NOW - 10 * MINUTE,
            ..common.clone()
        };
        assert_eq!(sessions, [common, idle]);
        // The leftover of the crash is fine in itself: only its process is missing.
        assert_eq!(read(&fixture.home(), NOW, |_, _| true).len(), 3);
    }

    #[test]
    fn what_was_said_never_leaves_the_reader_and_nothing_is_written() {
        let fixture = fixture();
        let before = fixture.snapshot();
        let sent = serde_json::to_string(&read(&fixture.home(), NOW, |_, _| true)).unwrap();
        assert!(!sent.contains("SECRET"), "{sent}");
        assert_eq!(fixture.snapshot(), before);
    }

    #[test]
    fn only_the_json_file_of_a_process_is_opened() {
        for other in [
            "100.key",
            "100.json.key",
            "100.key.json",
            "a.json",
            "100",
            ".json",
            "-1.json",
        ] {
            assert_eq!(pid_of(Path::new(other)), None, "{other}");
        }
        assert_eq!(pid_of(Path::new("/x/sessions/100.json")), Some(100));
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_a_key_is_not_followed() {
        let fixture = Fixture::new("claude");
        let sessions = fixture.path("home/sessions");
        fs::write(
            sessions.join("900.key"),
            fs::read(sessions.join("100.json")).unwrap(),
        )
        .unwrap();
        fs::remove_file(sessions.join("100.json")).unwrap();
        std::os::unix::fs::symlink(sessions.join("900.key"), sessions.join("900.json")).unwrap();
        let sessions = read(&fixture.home(), NOW, running);
        assert_eq!(sessions.iter().map(|s| &s.id).collect::<Vec<_>>(), [IDLE]);
    }

    #[cfg(unix)]
    #[test]
    fn a_link_to_a_project_or_a_transcript_is_not_followed() {
        for link in ["home/projects/-work", TRANSCRIPT] {
            let fixture = fixture();
            fixture.link(link);
            let sessions = read(&fixture.home(), NOW, running);
            let busy = sessions.iter().find(|s| s.id == BUSY).unwrap();
            // Only its own file in `sessions/` tells, and not the transcript, which moved a minute ago.
            assert_eq!(
                (busy.title.as_deref(), busy.last_activity_at),
                (None, NOW - 2 * MINUTE),
                "{link}"
            );
            fs::remove_dir_all(fixture.path("home/sessions")).unwrap();
            assert_eq!(read(&fixture.home(), NOW, running), [], "{link}");
        }
    }

    #[test]
    fn broken_files_and_missing_fields_only_hide_their_own_session() {
        let fixture = fixture();
        for (name, text) in [
            ("400", ""),
            ("401", "{\"sessionId\": \"4"),
            ("402", "[]"),
            (
                "403",
                "{\"sessionId\": \"../../x\", \"cwd\": 5, \"updatedAt\": 1}",
            ),
            ("404", "{\"cwd\": null}"),
        ] {
            fixture.write(&format!("home/sessions/{name}.json"), text);
        }
        assert_eq!(read(&fixture.home(), NOW, running).len(), 2);
        // An unknown status leaves it to the last activity.
        let entry = fs::read_to_string(fixture.path("home/sessions/100.json")).unwrap();
        fixture.write("home/sessions/100.json", &entry.replace("\"busy\"", "\"shell\""));
        assert_eq!(read(&fixture.home(), NOW, running)[0].busy, None);
    }

    #[test]
    fn a_session_without_a_transcript_still_shows() {
        let fixture = fixture();
        fs::remove_dir_all(fixture.path("home/projects")).unwrap();
        let sessions = read(&fixture.home(), NOW, running);
        assert_eq!(sessions.len(), 2);
        let busy = sessions.iter().find(|s| s.id == BUSY).unwrap();
        assert_eq!(
            (busy.title.as_deref(), busy.last_activity_at),
            (None, NOW - 2 * MINUTE)
        );
    }

    #[test]
    fn without_the_list_of_sessions_the_transcripts_that_just_moved_tell() {
        let fixture = fixture();
        fs::remove_dir_all(fixture.path("home/sessions")).unwrap();
        fixture.age("home/projects/-work/agent-5.jsonl", 1);
        let read = || read(&fixture.home(), NOW, |_, _| false);
        let sessions = read();
        assert_eq!(sessions.len(), 1);
        assert_eq!((sessions[0].id.as_str(), sessions[0].busy), (BUSY, None));
        fixture.age(TRANSCRIPT, 60);
        assert_eq!(read(), []);
    }

    #[test]
    fn no_folder_is_no_session() {
        assert_eq!(read(Path::new("/nowhere/.claude"), NOW, running), []);
    }

    #[test]
    fn a_process_is_not_the_one_of_a_session_that_started_before_it() {
        let own = std::process::id();
        let now = super::super::to_millis(std::time::SystemTime::now());
        assert!(is_alive(own, None));
        assert!(is_alive(own, Some(now + 60_000)));
        assert!(!is_alive(own, Some(now - 24 * 60 * MINUTE)));
        assert!(!is_alive(u32::MAX - 1, None));
    }
}
