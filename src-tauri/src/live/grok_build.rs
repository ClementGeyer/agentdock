//! The cloud agents of Grok Build, with an API key that the user can enter in the settings. Only GET requests, and only
//! to api.cursor.com. The key is in the keychain of the system and in memory: the page sends it once and never gets it
//! back, and it is in no error.

use std::collections::HashMap;
use std::fmt;
use std::future::Future;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use reqwest::{header, redirect, Client, StatusCode};
use serde::{Deserialize, Serialize};
use tauri::State;

use super::{clean_title, git, is_id, lenient, read_time, to_millis, Lenient, Session, Source, RECENT_MS};

const API: &str = "https://api.cursor.com";
/// The latest 100, as an older agent can be at work again.
const LIST: &str = "/v1/agents?limit=100&includeArchived=false";
/// Each one takes a request or two.
const MAX_AGENTS: usize = 20;
const READ_EVERY: Duration = Duration::from_secs(30);
const MAX_WAIT: Duration = Duration::from_secs(15 * 60);
const MAX_KEY: usize = 512;

/// The API key. It cannot be printed by mistake.
#[derive(Clone, PartialEq)]
struct Key(String);

impl fmt::Debug for Key {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("Key(…)")
    }
}

impl Key {
    fn parse(typed: &str) -> Option<Self> {
        let key = typed.trim();
        let is_key = (1..=MAX_KEY).contains(&key.len()) && key.chars().all(|c| c.is_ascii_graphic());
        is_key.then(|| Self(key.to_string()))
    }
}

/// Why there is no fresh answer, in the only words that the page gets.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Problem {
    /// What was typed cannot be a key.
    NotAKey,
    /// The system did not let the app use its keychain.
    Keychain,
    /// Grok Build does not take the key.
    Refused,
    Limited,
    Unreachable,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Answer {
    /// Whether there is a key. Without one, nothing is ever asked.
    has_key: bool,
    problem: Option<Problem>,
    sessions: Vec<Session>,
}

#[derive(Debug, PartialEq)]
enum Failure {
    Refused,
    Limited(Option<Duration>),
    Unreachable,
    /// About this one address only.
    Other,
}

/// All that is kept of an answer, for the three addresses that are read. The `result` of a run, which is what the agent
/// replied, is in none of these fields, so it is skipped.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Reply {
    /// Of the list of agents.
    #[serde(deserialize_with = "lenient")]
    items: Option<Vec<Lenient<Agent>>>,
    /// Of an agent.
    #[serde(deserialize_with = "lenient")]
    repos: Option<Vec<Lenient<Checkout>>>,
    /// Of a run.
    #[serde(deserialize_with = "lenient")]
    git: Option<RunGit>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Agent {
    #[serde(deserialize_with = "lenient")]
    id: Option<String>,
    #[serde(deserialize_with = "lenient")]
    name: Option<String>,
    #[serde(deserialize_with = "lenient")]
    status: Option<String>,
    #[serde(deserialize_with = "read_time")]
    updated_at: Option<i64>,
    #[serde(deserialize_with = "lenient")]
    latest_run_id: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Checkout {
    #[serde(deserialize_with = "lenient")]
    url: Option<String>,
    #[serde(deserialize_with = "lenient")]
    starting_ref: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct RunGit {
    #[serde(deserialize_with = "lenient")]
    branches: Option<Vec<Lenient<Branch>>>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Branch {
    #[serde(deserialize_with = "lenient")]
    repo_url: Option<String>,
    #[serde(deserialize_with = "lenient")]
    branch: Option<String>,
    #[serde(deserialize_with = "lenient")]
    pr_url: Option<String>,
}

trait KeyStore: Send + Sync {
    fn get(&self) -> Result<Option<Key>, Problem>;
    fn set(&self, key: &Key) -> Result<(), Problem>;
    fn remove(&self) -> Result<(), Problem>;
}

/// Windows Credential Manager, or the Keychain of macOS.
struct Keychain {
    service: String,
}

impl Keychain {
    fn entry(&self) -> Result<keyring::Entry, Problem> {
        keyring::Entry::new(&self.service, "Grok Build API key").map_err(|_| Problem::Keychain)
    }
}

impl KeyStore for Keychain {
    fn get(&self) -> Result<Option<Key>, Problem> {
        match self.entry()?.get_password() {
            Ok(key) => Ok(Key::parse(&key)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err(Problem::Keychain),
        }
    }

    fn set(&self, key: &Key) -> Result<(), Problem> {
        self.entry()?.set_password(&key.0).map_err(|_| Problem::Keychain)
    }

    fn remove(&self) -> Result<(), Problem> {
        match self.entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err(Problem::Keychain),
        }
    }
}

#[derive(Default)]
struct Known {
    /// None until the keychain was read. It is read once, since macOS can ask the user each time.
    key: Option<Option<Key>>,
    /// Goes up with each change of key: an answer for an earlier one is thrown away.
    version: u32,
    problem: Option<Problem>,
    sessions: Vec<Session>,
    /// The repo and the starting branch of each agent, which do not change.
    repos: HashMap<String, (String, Option<String>)>,
    failures: u32,
    next: Option<Instant>,
}

impl Known {
    fn answer(&self) -> Answer {
        Answer {
            has_key: matches!(self.key, Some(Some(_))),
            problem: self.problem,
            sessions: self.sessions.clone(),
        }
    }
}

pub struct GrokBuild {
    client: Client,
    store: Arc<dyn KeyStore>,
    known: Mutex<Known>,
    /// One reading at a time. The others wait for its answer.
    reading: tokio::sync::Mutex<()>,
    /// One change of key at a time, in the keychain and in `known`, so that the two always agree.
    changing: tokio::sync::Mutex<()>,
}

impl GrokBuild {
    /// `service` is the name of the key in the keychain.
    pub fn new(service: &str) -> Self {
        Self::with_store(Arc::new(Keychain {
            service: service.to_string(),
        }))
    }

    fn with_store(store: Arc<dyn KeyStore>) -> Self {
        let client = Client::builder()
            .user_agent("agentdock")
            .https_only(true)
            // The key never follows an answer to another address.
            .redirect(redirect::Policy::none())
            .timeout(Duration::from_secs(10))
            .build()
            .expect("HTTP client");
        Self {
            client,
            store,
            known: Mutex::default(),
            reading: tokio::sync::Mutex::default(),
            changing: tokio::sync::Mutex::default(),
        }
    }

    fn known(&self) -> MutexGuard<'_, Known> {
        self.known.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Runs on a thread of its own, since the system can ask the user for a password.
    async fn in_store<T: Send + 'static>(
        &self,
        act: impl FnOnce(&dyn KeyStore) -> Result<T, Problem> + Send + 'static,
    ) -> Result<T, Problem> {
        let store = self.store.clone();
        tauri::async_runtime::spawn_blocking(move || act(store.as_ref()))
            .await
            .unwrap_or(Err(Problem::Keychain))
    }

    async fn change_key(&self, key: Option<Key>) -> Result<(), Problem> {
        let _changing = self.changing.lock().await;
        let new = key.clone();
        self.in_store(move |store| match &new {
            Some(key) => store.set(key),
            None => store.remove(),
        })
        .await?;
        let mut known = self.known();
        *known = Known {
            key: Some(key),
            version: known.version + 1,
            ..Known::default()
        };
        Ok(())
    }

    async fn get(&self, key: Key, path: String) -> Result<Reply, Failure> {
        let request = self.client.get(format!("{API}{path}")).bearer_auth(key.0);
        let response = request.send().await.map_err(|_| Failure::Unreachable)?;
        match response.status() {
            StatusCode::OK => response.json().await.map_err(|_| Failure::Other),
            status => Err(failure(status, response.headers())),
        }
    }

    /// The agents at work, from memory or else from `ask`, which gets the key and the path of a GET request.
    async fn agents<A>(&self, now: i64, clock: Instant, ask: impl Fn(Key, String) -> A) -> Answer
    where
        A: Future<Output = Result<Reply, Failure>>,
    {
        let _reading = self.reading.lock().await;
        if self.known().key.is_none() {
            let read = self.in_store(|store| store.get()).await;
            let mut known = self.known();
            // A key that was just typed is newer than the one that was read.
            if known.key.is_none() {
                known.problem = read.as_ref().err().copied();
                known.key = Some(read.unwrap_or(None));
            }
        }
        let (key, version, mut repos) = {
            let known = self.known();
            match &known.key {
                Some(Some(key)) if known.next.is_none_or(|next| clock >= next) => {
                    (key.clone(), known.version, known.repos.clone())
                }
                _ => return known.answer(),
            }
        };
        let read = read_agents(now, &mut repos, |path| ask(key.clone(), path)).await;
        let mut known = self.known();
        if known.version != version {
            return known.answer();
        }
        let mut asked = None;
        known.problem = match read {
            Ok(sessions) => {
                known.sessions = sessions;
                None
            }
            // What was known still holds: without news, it ages until the page hides it.
            Err(Failure::Limited(wait)) => {
                asked = wait;
                Some(Problem::Limited)
            }
            Err(Failure::Refused) => {
                known.sessions.clear();
                Some(Problem::Refused)
            }
            Err(Failure::Unreachable | Failure::Other) => Some(Problem::Unreachable),
        };
        known.failures = known.problem.map_or(0, |_| known.failures + 1);
        known.repos = repos;
        known.next = Some(clock + wait_after(known.failures, asked));
        known.answer()
    }
}

fn failure(status: StatusCode, headers: &header::HeaderMap) -> Failure {
    let seconds = || headers.get(header::RETRY_AFTER)?.to_str().ok()?.parse().ok();
    match status {
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => Failure::Refused,
        StatusCode::TOO_MANY_REQUESTS => Failure::Limited(seconds().map(Duration::from_secs)),
        status if status.is_server_error() => Failure::Unreachable,
        _ => Failure::Other,
    }
}

/// Twice as long after each failure, and never less than what Grok Build asked for.
fn wait_after(failures: u32, asked: Option<Duration>) -> Duration {
    let wait = READ_EVERY
        .saturating_mul(2_u32.saturating_pow(failures))
        .min(MAX_WAIT);
    wait.max(asked.unwrap_or_default().min(Duration::from_secs(60 * 60)))
}

/// One agent that cannot be read does not hide the others.
fn optional(read: Result<Reply, Failure>) -> Result<Reply, Failure> {
    match read {
        Err(Failure::Other) => Ok(Reply::default()),
        read => read,
    }
}

async fn read_agents<A>(
    now: i64,
    repos: &mut HashMap<String, (String, Option<String>)>,
    ask: impl Fn(String) -> A,
) -> Result<Vec<Session>, Failure>
where
    A: Future<Output = Result<Reply, Failure>>,
{
    let list = ask(LIST.to_string()).await?;
    let items = list.items.ok_or(Failure::Other)?;
    let at_work = items.iter().filter_map(|Lenient(item)| {
        let item = item.as_ref()?;
        let id = item.id.as_deref().filter(|id| is_id(id))?;
        let (busy, at) = match item.status.as_deref()? {
            // A turn is running right now. Nothing says that `updatedAt` moves meanwhile.
            "ACTIVE" => (true, now),
            "IDLE" => (false, item.updated_at.filter(|at| now - at < RECENT_MS)?),
            _ => return None,
        };
        Some((id, busy, at, item))
    });
    let at_work: Vec<_> = at_work.take(MAX_AGENTS).collect();
    repos.retain(|id, _| at_work.iter().any(|(known, ..)| known == id));

    let mut sessions = Vec::new();
    for (id, busy, last_activity_at, item) in at_work {
        if !repos.contains_key(id) {
            let agent = optional(ask(format!("/v1/agents/{id}")).await)?;
            let first = agent.repos.into_iter().flatten().next();
            let source = first.and_then(|Lenient(source)| source).unwrap_or_default();
            if let Some(repo) = source.url.as_deref().and_then(git::repo_of) {
                let branch = source.starting_ref.filter(|name| !is_commit(name));
                repos.insert(id.to_string(), (repo, branch));
            }
        }
        let Some((repo, start)) = repos.get(id) else {
            continue;
        };
        let run = match item.latest_run_id.as_deref().filter(|run| is_id(run)) {
            Some(run) => optional(ask(format!("/v1/agents/{id}/runs/{run}")).await)?,
            None => Reply::default(),
        };
        let branches = run.git.and_then(|git| git.branches).unwrap_or_default();
        let is_here = |branch: &Branch| {
            let of = branch.repo_url.as_deref().and_then(git::repo_of);
            of.is_some_and(|of| of.eq_ignore_ascii_case(repo))
        };
        let pushed = branches.into_iter().filter_map(|Lenient(b)| b).find(is_here);
        let is_pushed = pushed.is_some();
        let Branch { branch, pr_url, .. } = pushed.unwrap_or_default();
        sessions.push(Session {
            source: Source::GrokBuild,
            cwd: None,
            changes: None,
            id: id.to_string(),
            repo: repo.clone(),
            branch: branch.or(start.clone()),
            title: item.name.as_deref().and_then(clean_title),
            model: None,
            effort: None,
            busy: Some(busy),
            last_activity_at,
            pushed: is_pushed,
            pull_url: pr_url,
            // Made from the id, so that the page can only be sent there.
            url: Some(format!("https://cursor.com/agents/{id}")),
        });
    }
    Ok(sessions)
}

/// An agent can start from a commit, which is no branch.
fn is_commit(name: &str) -> bool {
    name.len() == 40 && name.chars().all(|c| c.is_ascii_hexdigit())
}

/// The agents at work, read again every 30 seconds at most, however often the page asks.
#[tauri::command]
pub async fn grok_build_agents(grok_build: State<'_, GrokBuild>) -> Result<Answer, Problem> {
    let grok_build = grok_build.inner();
    let ask = |key, path| grok_build.get(key, path);
    Ok(grok_build
        .agents(to_millis(SystemTime::now()), Instant::now(), ask)
        .await)
}

#[tauri::command]
pub async fn grok_build_set_key(grok_build: State<'_, GrokBuild>, key: String) -> Result<(), Problem> {
    let key = Key::parse(&key).ok_or(Problem::NotAKey)?;
    grok_build.change_key(Some(key)).await
}

#[tauri::command]
pub async fn grok_build_remove_key(grok_build: State<'_, GrokBuild>) -> Result<(), Problem> {
    grok_build.change_key(None).await
}

#[cfg(test)]
mod tests {
    use super::super::fixtures::{MINUTE, NOW};
    use super::*;
    use std::cell::RefCell;
    use tauri::async_runtime::block_on;

    /// Stands for the keychain.
    #[derive(Default)]
    struct Memory {
        key: Mutex<Option<Key>>,
        is_locked: bool,
        reads: Mutex<u32>,
        /// Held during a change, which takes a moment.
        change: Mutex<()>,
        overlaps: Mutex<u32>,
    }

    impl Memory {
        fn change(&self, key: Option<Key>) -> Result<(), Problem> {
            let Ok(_alone) = self.change.try_lock() else {
                *self.overlaps.lock().unwrap() += 1;
                return Ok(());
            };
            std::thread::sleep(Duration::from_millis(5));
            *self.key.lock().unwrap() = key;
            Ok(())
        }
    }

    impl KeyStore for Memory {
        fn get(&self) -> Result<Option<Key>, Problem> {
            *self.reads.lock().unwrap() += 1;
            if self.is_locked {
                return Err(Problem::Keychain);
            }
            Ok(self.key.lock().unwrap().clone())
        }
        fn set(&self, key: &Key) -> Result<(), Problem> {
            self.change(Some(key.clone()))
        }
        fn remove(&self) -> Result<(), Problem> {
            self.change(None)
        }
    }

    fn with_key() -> GrokBuild {
        let store = Memory::default();
        store.set(&Key("key_secret".into())).unwrap();
        GrokBuild::with_store(Arc::new(store))
    }

    /// What the API answered, from `fixtures/live/grok-build`.
    fn recorded(path: &str) -> Result<Reply, Failure> {
        let file = match path {
            LIST => "agents".to_string(),
            _ => {
                let (kind, n) = match path.rsplit_once("/runs/run-") {
                    Some((_, n)) => ("run", n),
                    None => ("agent", &path[path.len() - 1..]),
                };
                format!("{kind}-{n}")
            }
        };
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/live/grok-build");
        let text = std::fs::read_to_string(dir.join(file + ".json")).map_err(|_| Failure::Other)?;
        Ok(serde_json::from_str(&text).unwrap())
    }

    /// One reading, some seconds after `start`. Also gives the paths that were asked.
    fn read_at(
        grok_build: &GrokBuild,
        start: Instant,
        seconds: u64,
        answer: impl Fn(&str) -> Result<Reply, Failure>,
    ) -> (Answer, Vec<String>) {
        let asked = RefCell::new(Vec::new());
        let ask = |key: Key, path: String| {
            assert_eq!(key.0, "key_secret");
            let answer = answer(&path);
            asked.borrow_mut().push(path);
            async { answer }
        };
        let answer = block_on(grok_build.agents(NOW, start + Duration::from_secs(seconds), ask));
        (answer, asked.into_inner())
    }

    #[test]
    fn active_and_recently_idle_agents_are_read_with_their_repo_and_branch() {
        let (answer, asked) = read_at(&with_key(), Instant::now(), 0, recorded);
        let id = |n| format!("bc-00000000-0000-0000-0000-00000000000{n}");
        let active = Session {
            source: Source::GrokBuild,
            cwd: None,
            changes: None,
            id: id(1),
            repo: "o/app".into(),
            branch: Some("debug".into()),
            title: Some("Show sessions before a push".into()),
            model: None,
            effort: None,
            busy: Some(true),
            last_activity_at: NOW,
            pushed: false,
            pull_url: None,
            url: Some(format!("https://cursor.com/agents/{}", id(1))),
        };
        let idle = Session {
            id: id(2),
            repo: "o/site".into(),
            branch: Some("cursor/tokens-1a2b".into()),
            title: Some("Migrate the tokens".into()),
            model: None,
            effort: None,
            busy: Some(false),
            last_activity_at: NOW - 10 * MINUTE,
            pushed: true,
            pull_url: Some("https://github.com/o/site/pull/12".into()),
            url: Some(format!("https://cursor.com/agents/{}", id(2))),
            ..active.clone()
        };
        assert_eq!(answer.sessions, [active, idle]);
        assert_eq!((answer.has_key, answer.problem), (true, None));
        // Nothing for the old one, nor for the archived one. The fifth has no repo yet.
        let of = |n| asked.iter().filter(|path| path.contains(&id(n))).count();
        assert_eq!([1, 2, 3, 4, 5].map(of), [2, 2, 0, 0, 1]);
        assert!(!serde_json::to_string(&answer).unwrap().contains("SECRET"));
    }

    #[test]
    fn what_an_agent_replied_is_not_even_kept_by_the_reader() {
        let id = "bc-00000000-0000-0000-0000-000000000002";
        let run = recorded(&format!("/v1/agents/{id}/runs/run-2")).unwrap();
        let kept = format!("{run:?}");
        assert!(kept.contains("cursor/tokens-1a2b"), "{kept}");
        assert!(!kept.contains("SECRET"), "{kept}");
    }

    #[test]
    fn it_is_read_every_30_seconds_at_most_and_a_repo_is_asked_once() {
        let (grok_build, start) = (with_key(), Instant::now());
        let first = read_at(&grok_build, start, 0, recorded);
        let again = read_at(&grok_build, start, 29, recorded);
        assert_eq!((again.0, again.1.len()), (first.0, 0));
        let (_, asked) = read_at(&grok_build, start, 30, recorded);
        assert_eq!(asked.iter().filter(|path| path.contains("/runs/")).count(), 2);
        assert_eq!(asked.iter().filter(|path| path.ends_with("000001")).count(), 0);
    }

    #[test]
    fn without_a_key_nothing_is_asked() {
        let grok_build = GrokBuild::with_store(Arc::new(Memory::default()));
        let (answer, asked) = read_at(&grok_build, Instant::now(), 0, recorded);
        let off = Answer {
            has_key: false,
            problem: None,
            sessions: vec![],
        };
        assert_eq!((answer, asked.len()), (off, 0));
    }

    #[test]
    fn a_keychain_that_refuses_is_asked_once_and_only_turns_the_source_off() {
        let store = Arc::new(Memory {
            is_locked: true,
            ..Memory::default()
        });
        let grok_build = GrokBuild::with_store(store.clone());
        for seconds in [0, 60] {
            let (answer, asked) = read_at(&grok_build, Instant::now(), seconds, recorded);
            assert_eq!((answer.has_key, answer.problem), (false, Some(Problem::Keychain)));
            assert_eq!(asked.len(), 0);
        }
        assert_eq!(*store.reads.lock().unwrap(), 1);
    }

    #[test]
    fn a_refused_key_shows_no_agent_and_a_new_one_is_tried_at_once() {
        let (grok_build, start) = (with_key(), Instant::now());
        read_at(&grok_build, start, 0, recorded);
        let (answer, _) = read_at(&grok_build, start, 30, |_| Err(Failure::Refused));
        assert_eq!(
            (answer.problem, answer.sessions.len()),
            (Some(Problem::Refused), 0)
        );
        block_on(grok_build.change_key(Key::parse(" key_secret\n"))).unwrap();
        let (answer, _) = read_at(&grok_build, start, 31, recorded);
        assert_eq!((answer.problem, answer.sessions.len()), (None, 2));

        block_on(grok_build.change_key(None)).unwrap();
        let (answer, asked) = read_at(&grok_build, start, 120, recorded);
        assert_eq!(
            (answer.has_key, answer.sessions.len(), asked.len()),
            (false, 0, 0)
        );
        assert_eq!(grok_build.store.get(), Ok(None));
    }

    #[test]
    fn two_changes_of_key_never_overlap_and_the_keychain_agrees_with_the_memory() {
        let store = Arc::new(Memory::default());
        let grok_build = Arc::new(GrokBuild::with_store(store.clone()));
        let changes: Vec<_> = (0..8)
            .map(|n| {
                let grok_build = grok_build.clone();
                let key = (n % 2 == 0).then(|| Key(format!("key_{n}")));
                tauri::async_runtime::spawn(async move { grok_build.change_key(key).await })
            })
            .collect();
        for change in changes {
            block_on(change).unwrap().unwrap();
        }
        assert_eq!(*store.overlaps.lock().unwrap(), 0);
        assert_eq!(grok_build.known().key, Some(store.get().unwrap()));
    }

    #[test]
    fn a_limit_keeps_what_was_known_and_waits_longer_each_time() {
        let (grok_build, start) = (with_key(), Instant::now());
        read_at(&grok_build, start, 0, recorded);
        let limited = |_: &str| Err(Failure::Limited(Some(Duration::from_secs(90))));
        let (answer, _) = read_at(&grok_build, start, 30, limited);
        assert_eq!(
            (answer.problem, answer.sessions.len()),
            (Some(Problem::Limited), 2)
        );
        assert_eq!(read_at(&grok_build, start, 119, recorded).1.len(), 0);
        assert_eq!(read_at(&grok_build, start, 120, recorded).0.problem, None);

        let seconds = |failures, asked| wait_after(failures, asked).as_secs();
        assert_eq!(
            [0, 1, 2, 3, 40].map(|n| seconds(n, None)),
            [30, 60, 120, 240, 900]
        );
        assert_eq!(seconds(1, Some(Duration::from_secs(5))), 60);
    }

    #[test]
    fn one_agent_that_cannot_be_read_does_not_hide_the_others() {
        let missing = |path: &str| match path.contains("000001") {
            true => Err(Failure::Other),
            false => recorded(path),
        };
        let (answer, _) = read_at(&with_key(), Instant::now(), 0, missing);
        assert_eq!((answer.problem, answer.sessions.len()), (None, 1));
        let odd = |_: &str| {
            let text = "{\"items\": [{\"id\": \"../me\", \"status\": \"ACTIVE\"}, 5]}";
            Ok(serde_json::from_str(text).unwrap())
        };
        assert_eq!(read_at(&with_key(), Instant::now(), 0, odd).0.sessions, []);
    }

    #[test]
    fn each_status_has_its_meaning() {
        let mut headers = header::HeaderMap::new();
        let of = |status, headers: &_| failure(status, headers);
        assert_eq!(of(StatusCode::UNAUTHORIZED, &headers), Failure::Refused);
        assert_eq!(
            of(StatusCode::TOO_MANY_REQUESTS, &headers),
            Failure::Limited(None)
        );
        headers.insert(header::RETRY_AFTER, "60".parse().unwrap());
        let wait = Some(Duration::from_secs(60));
        assert_eq!(
            of(StatusCode::TOO_MANY_REQUESTS, &headers),
            Failure::Limited(wait)
        );
        assert_eq!(of(StatusCode::BAD_GATEWAY, &headers), Failure::Unreachable);
        assert_eq!(of(StatusCode::FOUND, &headers), Failure::Other);
    }

    #[test]
    fn a_key_is_never_printed_nor_sent_to_the_page() {
        let grok_build = with_key();
        let (answer, _) = read_at(&grok_build, Instant::now(), 0, recorded);
        let key = Key("key_secret".into());
        for text in [
            format!("{key:?}"),
            format!("{answer:?}"),
            serde_json::to_string(&answer).unwrap(),
        ] {
            assert!(!text.contains("key_secret"), "{text}");
        }
    }

    #[test]
    fn what_cannot_be_a_key_is_refused_before_the_keychain() {
        for bad in ["", "  ", "two words", "k\ney", "clé", &"k".repeat(MAX_KEY + 1)] {
            assert_eq!(Key::parse(bad), None, "{bad}");
        }
    }
}
