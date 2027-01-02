//! The agents at work before they push: local Claude and Codex sessions, and the cloud agents of Grok Build.
//! Monitoring only. Files are opened to read and never written, moved or locked, and only the fields of `Session` leave
//! these readers: what was said in a session is never kept, logged or sent. Nothing here returns what went wrong with a
//! file either, since an error can quote it: a file that cannot be read only tells less.

mod claude;
mod codex;
mod git;
pub mod grok_build;

use std::fmt;
use std::fs::{self, DirEntry, File};
use std::io::{Read, Seek, SeekFrom};
use std::marker::PhantomData;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::de::value::{Error as Mismatch, MapAccessDeserializer, SeqAccessDeserializer};
use serde::de::{DeserializeOwned, IgnoredAny, IntoDeserializer, MapAccess, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};

/// A session that is quiet for longer is not worth reading. The page decides what is shown, and hides it well before:
/// see `LIVE_GONE_MS` in `src/domain/live.ts`.
const RECENT_MS: i64 = 60 * 60_000;
/// The end of a transcript that is read for its metadata.
const TAIL: u64 = 256 * 1024;
const MAX_TITLE: usize = 80;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
enum Source {
    Claude,
    Codex,
    GrokBuild,
}

/// All that the page learns about a session.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    source: Source,
    #[serde(skip)]
    cwd: Option<PathBuf>,
    #[serde(skip_serializing_if = "Option::is_none")]
    changes: Option<git::Changes>,
    id: String,
    /// "owner/name" on GitHub. A session without one is not reported at all.
    repo: String,
    branch: Option<String>,
    title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    effort: Option<String>,
    /// Is a turn under way? `None` when the source does not say, and then only the last activity tells.
    busy: Option<bool>,
    last_activity_at: i64,
    /// Whether its branch is known to be on GitHub. Always false for a local session, which does not tell.
    pushed: bool,
    pull_url: Option<String>,
    /// Its own page, for a cloud agent.
    url: Option<String>,
}

/// The folder of a tool: where its variable says, or else `name` in the home of the user. `env` reads a variable.
fn tool_home(os: &str, variable: &str, name: &str, env: impl Fn(&str) -> Option<String>) -> Option<PathBuf> {
    let set = |key: &str| env(key).filter(|value| !value.trim().is_empty());
    if let Some(home) = set(variable) {
        return Some(home.into());
    }
    Some(match os {
        "windows" => format!("{}\\{name}", set("USERPROFILE")?).into(),
        _ => format!("{}/{name}", set("HOME")?).into(),
    })
}

/// What is in a folder, without the links: one could lead to a key, or anywhere else.
fn entries(dir: &Path) -> impl Iterator<Item = DirEntry> {
    let entries = fs::read_dir(dir).into_iter().flatten().flatten();
    entries.filter(|entry| entry.file_type().is_ok_and(|t| !t.is_symlink()))
}

fn to_millis(at: SystemTime) -> i64 {
    at.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

/// `fs::metadata` and not the one of a folder entry: Windows only updates the latter once the file is closed.
fn modified_at(path: &Path) -> Option<i64> {
    fs::metadata(path).ok()?.modified().ok().map(to_millis)
}

/// A date as milliseconds, or as text like "2027-01-01T10:00:00Z".
#[derive(Deserialize)]
#[serde(untagged)]
enum Date {
    Millis(f64),
    Text(String),
}

fn read_time<'de, D: Deserializer<'de>>(field: D) -> Result<Option<i64>, D::Error> {
    Ok(match lenient(field)? {
        Some(Date::Millis(ms)) => Some(ms as i64),
        Some(Date::Text(text)) => {
            let at = time::OffsetDateTime::parse(&text, &time::format_description::well_known::Rfc3339);
            at.ok().map(|at| (at.unix_timestamp_nanos() / 1_000_000) as i64)
        }
        None => None,
    })
}

/// A field whose type is not the expected one counts as missing, so that the others still do. These formats can change.
fn lenient<'de, D: Deserializer<'de>, T: DeserializeOwned>(field: D) -> Result<Option<T>, D::Error> {
    Ok(Lenient::deserialize(field)?.0)
}

/// What `lenient` reads, also for each item of a list. What does not fit is skipped as it is read, and never kept.
/// The fields of a `T` with fields must be lenient too: a strict one would stop in the middle of a value.
#[derive(Debug)]
struct Lenient<T>(Option<T>);

impl<'de, T: DeserializeOwned> Deserialize<'de> for Lenient<T> {
    fn deserialize<D: Deserializer<'de>>(field: D) -> Result<Self, D::Error> {
        field.deserialize_any(LenientVisitor(PhantomData))
    }
}

struct LenientVisitor<T>(PhantomData<T>);

impl<T: DeserializeOwned> LenientVisitor<T> {
    fn read<'de, E>(value: impl IntoDeserializer<'de, Mismatch>) -> Result<Lenient<T>, E> {
        Ok(Lenient(T::deserialize(value.into_deserializer()).ok()))
    }
}

impl<'de, T: DeserializeOwned> Visitor<'de> for LenientVisitor<T> {
    type Value = Lenient<T>;

    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("anything")
    }
    fn visit_bool<E>(self, value: bool) -> Result<Lenient<T>, E> {
        Self::read(value)
    }
    fn visit_i64<E>(self, value: i64) -> Result<Lenient<T>, E> {
        Self::read(value)
    }
    fn visit_u64<E>(self, value: u64) -> Result<Lenient<T>, E> {
        Self::read(value)
    }
    fn visit_f64<E>(self, value: f64) -> Result<Lenient<T>, E> {
        Self::read(value)
    }
    fn visit_str<E>(self, value: &str) -> Result<Lenient<T>, E> {
        Self::read(value)
    }
    fn visit_unit<E>(self) -> Result<Lenient<T>, E> {
        Ok(Lenient(None))
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut items: A) -> Result<Lenient<T>, A::Error> {
        let value = T::deserialize(SeqAccessDeserializer::new(&mut items)).ok();
        // The rest of the line can only be read from the end of the list.
        while items.next_element::<IgnoredAny>()?.is_some() {}
        Ok(Lenient(value))
    }
    fn visit_map<A: MapAccess<'de>>(self, mut fields: A) -> Result<Lenient<T>, A::Error> {
        let value = T::deserialize(MapAccessDeserializer::new(&mut fields)).ok();
        while fields.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
        Ok(Lenient(value))
    }
}

/// The complete lines at the end of a file, and whether there are earlier ones.
struct Tail {
    bytes: Vec<u8>,
    is_cut: bool,
}

impl Tail {
    fn read(path: &Path, max: u64) -> Option<Self> {
        let mut file = File::open(path).ok()?;
        let length = file.metadata().ok()?.len();
        let start = length.saturating_sub(max);
        file.seek(SeekFrom::Start(start)).ok()?;
        let mut bytes = Vec::new();
        file.take(max).read_to_end(&mut bytes).ok()?;
        if start > 0 {
            let first_end = bytes
                .iter()
                .position(|b| *b == b'\n')
                .map_or(bytes.len(), |end| end + 1);
            bytes.drain(..first_end);
        }
        Some(Self {
            bytes,
            is_cut: start > 0,
        })
    }

    /// Each line as a `T`, which names the only fields that are kept. A broken or half-written line is left out.
    fn lines<'a, T: Deserialize<'a>>(&'a self) -> impl DoubleEndedIterator<Item = T> + 'a {
        self.bytes
            .split(|b| *b == b'\n')
            .filter_map(|line| serde_json::from_slice(line).ok())
    }
}

/// An id that goes in a path or an address, so it cannot lead anywhere else.
fn is_id(id: &str) -> bool {
    (1..=128).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))
}

/// A title on one line, cut short.
fn clean_title(title: &str) -> Option<String> {
    let words = title.split(|c: char| c.is_whitespace() || c.is_control());
    let line = words.filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    if line.chars().count() <= MAX_TITLE {
        return Some(line).filter(|l| !l.is_empty());
    }
    let start: String = line.chars().take(MAX_TITLE - 1).collect();
    Some(format!("{}…", start.trim_end()))
}

/// One line per session, the one that was last active.
fn without_twins(mut sessions: Vec<Session>) -> Vec<Session> {
    sessions.sort_by_key(|s| std::cmp::Reverse(s.last_activity_at));
    let mut seen = std::collections::HashSet::new();
    sessions.retain(|s| seen.insert(s.id.clone()));
    sessions
}

/// The Claude and Codex sessions of this computer.
#[tauri::command]
pub async fn live_sessions(targets: std::collections::HashMap<String, String>) -> Vec<Session> {
    let read = move || {
        let now = to_millis(SystemTime::now());
        let home = |variable, name| {
            tool_home(std::env::consts::OS, variable, name, |key| {
                std::env::var(key).ok()
            })
        };
        let claude = home("CLAUDE_CONFIG_DIR", ".claude").map(|h| claude::read(&h, now, claude::is_alive));
        let codex = home("CODEX_HOME", ".codex").map(|h| codex::read(&h, now));
        let mut cache = std::collections::HashMap::new();
        let mut sessions: Vec<_> = [claude, codex].into_iter().flatten().flatten().collect();
        for session in &mut sessions {
            let Some(target) = targets.get(&session.repo.to_ascii_lowercase()) else {
                continue;
            };
            let Some(cwd) = session.cwd.as_deref() else {
                continue;
            };
            if now - session.last_activity_at >= 30 * 60_000 {
                continue;
            }
            session.changes = cache
                .entry((cwd.to_owned(), target.clone()))
                .or_insert_with(|| git::changes(cwd, target))
                .clone();
        }
        sessions
    };
    tauri::async_runtime::spawn_blocking(read)
        .await
        .unwrap_or_default()
}

#[cfg(test)]
mod fixtures {
    use super::*;
    use std::time::Duration;

    /// 2027-01-01T12:00:00Z
    pub const NOW: i64 = 1_798_804_800_000;
    pub const MINUTE: i64 = 60_000;

    /// A copy of a folder of `fixtures/live`, beside a git checkout that `{{WORK}}` stands for in its files.
    pub struct Fixture {
        dir: tempfile::TempDir,
    }

    impl Fixture {
        pub fn new(name: &str) -> Self {
            let fixture = Self {
                dir: tempfile::tempdir().unwrap(),
            };
            fixture.write(
                "work/.git/config",
                "[core]\n\tbare = false\n[remote \"origin\"]\n\turl = git@github.com:o/app.git\n",
            );
            fixture.write("work/.git/HEAD", "ref: refs/heads/debug\n");
            let from = Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("fixtures/live")
                .join(name);
            fixture.copy(&from, "home");
            fixture
        }

        fn copy(&self, from: &Path, to: &str) {
            for entry in fs::read_dir(from).unwrap() {
                let entry = entry.unwrap();
                let to = format!("{to}/{}", entry.file_name().to_str().unwrap());
                if entry.file_type().unwrap().is_dir() {
                    self.copy(&entry.path(), &to);
                } else {
                    // Inside a JSON string, the backslashes of Windows are doubled.
                    let work = serde_json::to_string(&self.path("work")).unwrap();
                    let text = fs::read_to_string(entry.path()).unwrap();
                    self.write(&to, &text.replace("{{WORK}}", work.trim_matches('"')));
                }
            }
        }

        pub fn path(&self, path: &str) -> PathBuf {
            path.split('/')
                .fold(self.dir.path().to_path_buf(), |p, part| p.join(part))
        }

        pub fn home(&self) -> PathBuf {
            self.path("home")
        }

        /// Moves a file or a folder away, and leaves a link to it in its place.
        #[cfg(unix)]
        pub fn link(&self, path: &str) {
            let (from, to) = (self.path(path), self.path("elsewhere"));
            fs::rename(&from, &to).unwrap();
            std::os::unix::fs::symlink(to, from).unwrap();
        }

        pub fn write(&self, path: &str, text: &str) {
            let path = self.path(path);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }

        /// Says that a file was last written some minutes before `NOW`.
        pub fn age(&self, path: &str, minutes: i64) {
            let at = UNIX_EPOCH + Duration::from_millis((NOW - minutes * MINUTE) as u64);
            let file = File::options().write(true).open(self.path(path)).unwrap();
            file.set_modified(at).unwrap();
        }

        /// Every file with its content and its date, to prove that reading changes nothing.
        pub fn snapshot(&self) -> Vec<(PathBuf, Vec<u8>, i64)> {
            fn walk(dir: &Path, found: &mut Vec<(PathBuf, Vec<u8>, i64)>) {
                for entry in fs::read_dir(dir).unwrap() {
                    let path = entry.unwrap().path();
                    if path.is_dir() {
                        walk(&path, found);
                    } else {
                        found.push((
                            path.clone(),
                            fs::read(&path).unwrap(),
                            modified_at(&path).unwrap(),
                        ));
                    }
                }
            }
            let mut found = Vec::new();
            walk(self.dir.path(), &mut found);
            found.sort();
            found
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_folder_of_a_tool_is_built_for_each_system() {
        let home = |os: &str, set: &[(&str, &str)]| {
            let env = |key: &str| set.iter().find(|(k, _)| *k == key).map(|(_, v)| v.to_string());
            let path = tool_home(os, "CODEX_HOME", ".codex", env);
            path.map(|p| p.to_str().unwrap().to_string())
        };
        let windows = ("USERPROFILE", "C:\\Users\\Ann");
        let mac = ("HOME", "/Users/ann");
        assert_eq!(
            home("windows", &[windows, mac]).unwrap(),
            "C:\\Users\\Ann\\.codex"
        );
        assert_eq!(home("macos", &[windows, mac]).unwrap(), "/Users/ann/.codex");
        for (os, moved) in [("windows", "D:\\codex"), ("macos", "/Volumes/x/codex")] {
            assert_eq!(home(os, &[windows, mac, ("CODEX_HOME", moved)]).unwrap(), moved);
        }
        // An empty variable is not a choice.
        assert_eq!(
            home("macos", &[mac, ("CODEX_HOME", " ")]).unwrap(),
            "/Users/ann/.codex"
        );
        assert_eq!(home("macos", &[]), None);
    }

    #[test]
    fn the_page_gets_these_fields_and_no_other() {
        let session = Session {
            source: Source::GrokBuild,
            cwd: None,
            changes: None,
            id: "a".into(),
            repo: "o/app".into(),
            branch: None,
            title: None,
            model: None,
            effort: None,
            busy: None,
            last_activity_at: 5,
            pushed: false,
            pull_url: None,
            url: None,
        };
        let sent = json!({
            "source": "grok-build", "id": "a", "repo": "o/app", "branch": null, "title": null, "busy": null,
            "lastActivityAt": 5, "pushed": false, "pullUrl": null, "url": null
        });
        assert_eq!(serde_json::to_value(session).unwrap(), sent);
    }

    #[test]
    fn a_title_is_one_short_line() {
        assert_eq!(clean_title("  Fix\n\tthe   dock \u{7}").unwrap(), "Fix the dock");
        assert_eq!(clean_title(" \n"), None);
        let long = clean_title(&"é".repeat(200)).unwrap();
        assert_eq!((long.chars().count(), long.ends_with('…')), (MAX_TITLE, true));
    }

    #[test]
    fn an_id_never_leads_to_another_path() {
        assert!(is_id("bc-00000000-0000-0000-0000-000000000001"));
        for bad in ["", "..", "a/b", "a\\b", "a.key", "a?b", "é", &"a".repeat(129)] {
            assert!(!is_id(bad), "{bad}");
        }
    }

    #[test]
    fn a_date_is_read_as_a_number_or_as_text() {
        let now = Some(fixtures::NOW);
        for (text, at) in [
            ("1798804800000", now),
            ("1798804800000.0", now),
            ("\"2027-01-01T12:00:00.000Z\"", now),
            ("\"2027-01-01T13:00:00+01:00\"", now),
            ("\"yesterday\"", None),
            ("{}", None),
            ("null", None),
        ] {
            let read = read_time(&mut serde_json::Deserializer::from_str(text)).unwrap();
            assert_eq!(read, at, "{text}");
        }
    }

    #[test]
    fn a_field_of_another_type_is_skipped_and_the_next_ones_are_read() {
        #[derive(Deserialize)]
        struct Inner {
            #[serde(default, deserialize_with = "lenient")]
            n: Option<i64>,
        }
        #[derive(Deserialize)]
        struct Fields {
            #[serde(default, deserialize_with = "lenient")]
            name: Option<String>,
            #[serde(default, deserialize_with = "lenient")]
            inner: Option<Inner>,
            #[serde(default, deserialize_with = "lenient")]
            list: Option<Vec<Lenient<Inner>>>,
            last: i64,
        }
        let odd = [
            "null",
            "5",
            "-5",
            "0.5",
            "true",
            "[[1], {\"n\": {}}]",
            "{\"n\": [1, {}], \"b\": {\"c\": 2}}",
            "{}",
        ];
        for odd in odd {
            let text = format!("{{\"name\": {odd}, \"inner\": {odd}, \"last\": 1}}");
            let fields: Fields = serde_json::from_str(&text).unwrap();
            assert!(
                fields.name.is_none() && fields.inner.and_then(|i| i.n).is_none(),
                "{odd}"
            );
            assert_eq!(fields.last, 1, "{odd}");

            let text =
                format!("{{\"name\": \"a\", \"list\": [{odd}, {{\"m\": [], \"n\": 2}}], \"last\": 1}}");
            let fields: Fields = serde_json::from_str(&text).unwrap();
            let list: Vec<_> = fields
                .list
                .unwrap()
                .into_iter()
                .map(|i| i.0.and_then(|i| i.n))
                .collect();
            assert_eq!(
                (fields.name.as_deref(), list),
                (Some("a"), vec![None, Some(2)]),
                "{odd}"
            );
        }
    }

    #[derive(Deserialize)]
    struct Numbered {
        n: i64,
    }

    #[test]
    fn only_the_complete_lines_of_the_end_of_a_file_are_read() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("x.jsonl");
        fs::write(&path, "{\"n\":1}\n{\"n\":2}\nnot json\n{\"n\":3}\n{\"n\":4").unwrap();
        let read = |max| {
            let tail = Tail::read(&path, max).unwrap();
            let numbers: Vec<_> = tail.lines::<Numbered>().map(|line| line.n).collect();
            (numbers, tail.is_cut)
        };
        assert_eq!(read(1000), (vec![1, 2, 3], false));
        assert_eq!(read(20), (vec![3], true));
        assert_eq!(read(3), (vec![], true));
        assert!(Tail::read(&dir.path().join("missing"), 10).is_none());
    }
}
