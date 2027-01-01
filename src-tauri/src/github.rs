//! Everything the app asks GitHub by itself goes through here. Only reads are possible, and the token never leaves Rust.
//! The one write is in `feedback.rs`, and only a click on Submit starts it.

use std::collections::HashMap;
use std::future::Future;
use std::process::{Command, Output, Stdio};
use std::time::{Duration, Instant};

use reqwest::{header, Client, Response, StatusCode};
use serde::Serialize;
use serde_json::{json, Value};
use tauri::State;
use tokio::sync::Mutex;

const API: &str = "https://api.github.com";
/// gh renews its token by itself, so ask it again regularly.
const TOKEN_TTL: Duration = Duration::from_secs(300);

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum ErrorKind {
    GhMissing,
    SignedOut,
    Offline,
    RateLimited,
    Github,
}

#[derive(Debug, Serialize, Clone)]
pub struct Error {
    kind: ErrorKind,
    message: String,
}

impl Error {
    pub(crate) fn new(kind: ErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
        }
    }
}

impl From<reqwest::Error> for Error {
    fn from(e: reqwest::Error) -> Self {
        let kind = if e.is_connect() || e.is_timeout() || e.is_request() {
            ErrorKind::Offline
        } else {
            ErrorKind::Github
        };
        Self::new(kind, e.without_url().to_string())
    }
}

pub struct GitHub {
    client: Client,
    token: Mutex<Option<(String, Instant)>>,
    /// Last answer per repo with its ETag: GitHub does not count an unchanged answer against the limit.
    runs: Mutex<HashMap<String, (String, Value)>>,
    /// Jobs of the runs that are over, by run id. They do not change anymore, so GitHub is asked once.
    jobs: Mutex<HashMap<u64, Value>>,
    /// The paths that a commit changed, by commit id. They never change, so GitHub is asked once.
    files: Mutex<HashMap<String, Vec<String>>>,
}

impl GitHub {
    pub fn new() -> Self {
        let client = Client::builder()
            .user_agent("agentdock")
            .https_only(true)
            .timeout(Duration::from_secs(20))
            .build()
            .expect("HTTP client");
        Self {
            client,
            token: Mutex::default(),
            runs: Mutex::default(),
            jobs: Mutex::default(),
            files: Mutex::default(),
        }
    }

    async fn token(&self, renew: bool) -> Result<String, Error> {
        let mut cached = self.token.lock().await;
        if let Some((token, at)) = cached.as_ref() {
            if !renew && at.elapsed() < TOKEN_TTL {
                return Ok(token.clone());
            }
        }
        let token = tauri::async_runtime::spawn_blocking(move || {
            if renew {
                // Any authenticated call makes gh renew an expired token.
                let _ = gh(&["api", "rate_limit", "--silent"]);
            }
            gh(&["auth", "token", "--hostname", "github.com"])
        })
        .await
        .map_err(|e| Error::new(ErrorKind::Github, e.to_string()))??;
        *cached = Some((token.clone(), Instant::now()));
        Ok(token)
    }

    async fn send(&self, build: impl Fn(&Client) -> reqwest::RequestBuilder) -> Result<Response, Error> {
        let mut renew = false;
        loop {
            let token = self.token(renew).await?;
            let response = build(&self.client)
                .bearer_auth(token)
                .header(header::ACCEPT, "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .send()
                .await?;
            match response.status() {
                StatusCode::UNAUTHORIZED if !renew => renew = true,
                StatusCode::UNAUTHORIZED => {
                    return Err(Error::new(ErrorKind::SignedOut, "GitHub refused the gh login"))
                }
                status if is_rate_limited(status, response.headers()) => {
                    return Err(Error::new(ErrorKind::RateLimited, "GitHub rate limit reached"))
                }
                status if status.is_success() || status == StatusCode::NOT_MODIFIED => return Ok(response),
                status => return Err(Error::new(ErrorKind::Github, format!("GitHub answered {status}"))),
            }
        }
    }

    /// The jobs of a run, from memory or else from `ask`, which gets the address and sends the request.
    /// An error is not kept, nor a run that is not over: the next refresh asks again.
    async fn run_jobs<A>(
        &self,
        repo: &str,
        run_id: u64,
        ask: impl FnOnce(String) -> A,
    ) -> Result<Value, Error>
    where
        A: Future<Output = Result<Value, Error>>,
    {
        if !is_repo_name(repo) {
            return Err(Error::new(ErrorKind::Github, "Not a repository name"));
        }
        if let Some(jobs) = self.jobs.lock().await.get(&run_id) {
            return Ok(jobs.clone());
        }
        let url = format!("{API}/repos/{repo}/actions/runs/{run_id}/jobs?per_page=10");
        let jobs = ask(url).await?["jobs"].take();
        if are_over(&jobs) {
            self.jobs.lock().await.insert(run_id, jobs.clone());
        }
        Ok(jobs)
    }

    /// The paths that a commit changed, from memory or else from `ask`, like `run_jobs`. An error is not kept.
    async fn commit_files<A>(
        &self,
        repo: &str,
        oid: &str,
        ask: impl FnOnce(String) -> A,
    ) -> Result<Vec<String>, Error>
    where
        A: Future<Output = Result<Value, Error>>,
    {
        if !is_repo_name(repo) || !is_commit_id(oid) {
            return Err(Error::new(ErrorKind::Github, "Not a commit"));
        }
        if let Some(files) = self.files.lock().await.get(oid) {
            return Ok(files.clone());
        }
        let commit = ask(format!("{API}/repos/{repo}/commits/{oid}")).await?;
        let files =
            changed_files(&commit).ok_or_else(|| Error::new(ErrorKind::Github, "No files in the answer"))?;
        self.files.lock().await.insert(oid.to_string(), files.clone());
        Ok(files)
    }
}

/// A merge brings the work of others, which its author did not edit: it has no files of its own.
fn changed_files(commit: &Value) -> Option<Vec<String>> {
    let files = commit["files"].as_array()?;
    if commit["parents"].as_array().is_some_and(|p| p.len() > 1) {
        return Some(Vec::new());
    }
    let path = |file: &Value| file["filename"].as_str().map(String::from);
    Some(files.iter().filter_map(path).collect())
}

/// A full id, SHA-1 or SHA-256. A short one or a branch name could change meaning later.
fn is_commit_id(oid: &str) -> bool {
    matches!(oid.len(), 40 | 64) && oid.chars().all(|c| c.is_ascii_hexdigit())
}

/// A run that never started has no job at all, and is over too.
fn are_over(jobs: &Value) -> bool {
    jobs.as_array()
        .is_some_and(|jobs| jobs.iter().all(|job| job["status"] == "completed"))
}

fn is_rate_limited(status: StatusCode, headers: &header::HeaderMap) -> bool {
    status == StatusCode::TOO_MANY_REQUESTS
        || (status == StatusCode::FORBIDDEN
            && (headers.contains_key(header::RETRY_AFTER)
                || headers.get("x-ratelimit-remaining").is_some_and(|v| v == "0")))
}

/// Where gh can be, by order of preference: in PATH, then where its installers put it. On Windows, the app may have
/// started before gh was added to PATH. On macOS and Linux, an app that a click starts does not have the PATH of a
/// terminal, so it never sees what Homebrew installed.
fn gh_programs(os: &str, program_files: Option<&str>) -> Vec<String> {
    let installed: &[&str] = match os {
        // Homebrew on Apple silicon, then on Intel, where the package of GitHub also goes, then MacPorts.
        "macos" => &["/opt/homebrew/bin/gh", "/usr/local/bin/gh", "/opt/local/bin/gh"],
        "linux" => &["/usr/local/bin/gh", "/home/linuxbrew/.linuxbrew/bin/gh"],
        _ => &[],
    };
    let windows = program_files.map(|p| format!("{p}\\GitHub CLI\\gh.exe"));
    std::iter::once("gh".to_string())
        .chain(installed.iter().map(ToString::to_string))
        .chain(windows)
        .collect()
}

/// Runs GitHub CLI, without a shell and without a window. An error only means that it was not found.
pub(crate) fn run_gh(args: &[&str]) -> Result<Output, Error> {
    let program_files = std::env::var("ProgramFiles").ok();
    for program in gh_programs(std::env::consts::OS, program_files.as_deref()) {
        let mut command = Command::new(program);
        command.args(args).stdin(Stdio::null());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        if let Ok(output) = command.output() {
            return Ok(output);
        }
    }
    Err(Error::new(ErrorKind::GhMissing, "GitHub CLI was not found"))
}

fn gh(args: &[&str]) -> Result<String, Error> {
    let output = run_gh(args)?;
    if !output.status.success() {
        return Err(Error::new(ErrorKind::SignedOut, "gh is not signed in"));
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

/// GraphQL runs a single operation when none is named, so checking how the document starts is enough.
fn is_read_only(query: &str) -> bool {
    let query = query.trim_start();
    query.starts_with("query") || query.starts_with('{')
}

/// The data of a GraphQL answer. One unreadable repo, or check, must not hide the others, so most errors only matter when
/// there is no data. But when a query is too heavy, GitHub leaves out parts of everything: a pull request would then look
/// fine without its failed check.
fn read_answer(mut answer: Value) -> Result<Value, Error> {
    let errors = answer["errors"].as_array().map_or(&[][..], Vec::as_slice);
    let cut_short = errors.iter().find(|e| e["type"] == "RESOURCE_LIMITS_EXCEEDED");
    let blank = answer["data"].is_null();
    if let Some(error) = cut_short.or(errors.first().filter(|_| blank)) {
        let kind = if error["type"] == "RATE_LIMITED" || error["type"] == "RATE_LIMIT" {
            ErrorKind::RateLimited
        } else {
            ErrorKind::Github
        };
        let message = error["message"].as_str().unwrap_or("Unknown error");
        return Err(Error::new(kind, message.trim_end_matches('.')));
    }
    if blank {
        return Err(Error::new(ErrorKind::Github, "Empty answer from GitHub"));
    }
    Ok(answer["data"].take())
}

pub(crate) fn is_repo_name(repo: &str) -> bool {
    let valid = |part: &str| {
        !part.is_empty()
            && !part.starts_with('.')
            && part
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    };
    matches!(repo.split_once('/'), Some((owner, name)) if valid(owner) && valid(name))
}

#[tauri::command]
pub async fn github_query(
    github: State<'_, GitHub>,
    query: String,
    variables: Value,
) -> Result<Value, Error> {
    if !is_read_only(&query) {
        return Err(Error::new(ErrorKind::Github, "Only read queries are allowed"));
    }
    let body = json!({ "query": query, "variables": variables });
    let response = github
        .send(|c| c.post(format!("{API}/graphql")).json(&body))
        .await?;
    read_answer(response.json().await?)
}

#[tauri::command]
pub async fn github_runs(github: State<'_, GitHub>, repo: String) -> Result<Value, Error> {
    if !is_repo_name(&repo) {
        return Err(Error::new(ErrorKind::Github, "Not a repository name"));
    }
    let known = github.runs.lock().await.get(&repo).cloned();
    let url = format!("{API}/repos/{repo}/actions/runs?per_page=30");
    let response = github
        .send(|c| match &known {
            Some((etag, _)) => c.get(&url).header(header::IF_NONE_MATCH, etag),
            None => c.get(&url),
        })
        .await?;
    if let (StatusCode::NOT_MODIFIED, Some((_, runs))) = (response.status(), known) {
        return Ok(runs);
    }
    let etag = response
        .headers()
        .get(header::ETAG)
        .and_then(|v| v.to_str().ok())
        .map(String::from);
    let mut answer: Value = response.json().await?;
    let runs = answer["workflow_runs"].take();
    if let Some(etag) = etag {
        github.runs.lock().await.insert(repo, (etag, runs.clone()));
    }
    Ok(runs)
}

#[tauri::command]
pub async fn github_run_jobs(github: State<'_, GitHub>, repo: String, run_id: u64) -> Result<Value, Error> {
    let github = github.inner();
    let ask = |url: String| async move { Ok(github.send(|c| c.get(&url)).await?.json().await?) };
    github.run_jobs(&repo, run_id, ask).await
}

#[tauri::command]
pub async fn github_commit_files(
    github: State<'_, GitHub>,
    repo: String,
    oid: String,
) -> Result<Vec<String>, Error> {
    let github = github.inner();
    let ask = |url: String| async move { Ok(github.send(|c| c.get(&url)).await?.json().await?) };
    github.commit_files(&repo, &oid, ask).await
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Like `ask_jobs`, for the files of a commit.
    fn ask_files(
        github: &GitHub,
        repo: &str,
        oid: &str,
        answer: Result<Value, Error>,
    ) -> (Option<Vec<String>>, Option<String>) {
        let mut asked = None;
        let files = tauri::async_runtime::block_on(github.commit_files(repo, oid, |url| {
            asked = Some(url);
            async { answer }
        }));
        (files.ok(), asked)
    }

    #[test]
    fn the_files_of_a_commit_are_asked_once_and_an_error_is_not_kept() {
        let github = GitHub::new();
        let oid = "a1".repeat(20);
        let url = Some(format!("https://api.github.com/repos/o/r/commits/{oid}"));
        let offline = || Err(Error::new(ErrorKind::Offline, "No network"));
        assert_eq!(ask_files(&github, "o/r", &oid, offline()), (None, url.clone()));
        assert_eq!(
            ask_files(&github, "o/r", &oid, Ok(json!({}))),
            (None, url.clone())
        );
        let answer =
            json!({ "parents": [{}], "files": [{ "filename": "src/a.ts" }, { "filename": "b.md" }] });
        let files = Some(vec!["src/a.ts".to_string(), "b.md".to_string()]);
        assert_eq!(ask_files(&github, "o/r", &oid, Ok(answer)), (files.clone(), url));
        assert_eq!(ask_files(&github, "o/r", &oid, offline()), (files, None));
    }

    #[test]
    fn a_merge_commit_has_no_files_of_its_own() {
        let merge = json!({ "parents": [{}, {}], "files": [{ "filename": "src/a.ts" }] });
        assert_eq!(changed_files(&merge), Some(vec![]));
    }

    #[test]
    fn the_files_of_a_bad_name_are_never_asked() {
        let github = GitHub::new();
        let oid = "a1".repeat(20);
        let answer = || Ok(json!({ "files": [] }));
        assert_eq!(ask_files(&github, "o/..", &oid, answer()), (None, None));
        for bad in ["", "main", "a1b2c3d", "../../../user", &"g1".repeat(20)] {
            assert_eq!(ask_files(&github, "o/r", bad, answer()), (None, None), "{bad}");
        }
        assert!(is_commit_id(&"a1".repeat(32)));
    }

    /// Asks for the jobs of a run, with `answer` in place of GitHub. Also gives the address, when GitHub was asked.
    fn ask_jobs(
        github: &GitHub,
        repo: &str,
        run_id: u64,
        answer: Result<Value, Error>,
    ) -> (Option<Value>, Option<String>) {
        let mut asked = None;
        let jobs = tauri::async_runtime::block_on(github.run_jobs(repo, run_id, |url| {
            asked = Some(url);
            async { answer }
        }));
        (jobs.ok(), asked)
    }
    const JOBS_OF_7: &str = "https://api.github.com/repos/o/r/actions/runs/7/jobs?per_page=10";

    #[test]
    fn the_jobs_of_a_run_that_is_over_are_asked_once() {
        let github = GitHub::new();
        let jobs = json!([{ "status": "completed", "conclusion": "failure" }]);
        let answer = || Ok(json!({ "total_count": 1, "jobs": jobs }));
        let first = ask_jobs(&github, "o/r", 7, answer());
        assert_eq!(first, (Some(jobs.clone()), Some(JOBS_OF_7.into())));
        let offline = Err(Error::new(ErrorKind::Offline, "No network"));
        assert_eq!(ask_jobs(&github, "o/r", 7, offline), (Some(jobs.clone()), None));
        // Another run has its own jobs.
        assert!(ask_jobs(&github, "o/r", 8, answer()).1.is_some());

        // A workflow that could not start has none, which is an answer too.
        let none = || Ok(json!({ "total_count": 0, "jobs": [] }));
        assert!(ask_jobs(&github, "o/r", 9, none()).1.is_some());
        assert_eq!(ask_jobs(&github, "o/r", 9, none()), (Some(json!([])), None));
    }

    #[test]
    fn an_error_or_a_run_that_goes_again_is_not_kept() {
        let github = GitHub::new();
        let failed = Err(Error::new(ErrorKind::Github, "GitHub answered 404"));
        assert_eq!(
            ask_jobs(&github, "o/r", 7, failed),
            (None, Some(JOBS_OF_7.into()))
        );
        for status in ["in_progress", "completed"] {
            let jobs = json!([{ "status": "completed" }, { "status": status }]);
            let answer = Ok(json!({ "jobs": jobs }));
            assert_eq!(
                ask_jobs(&github, "o/r", 7, answer),
                (Some(jobs), Some(JOBS_OF_7.into()))
            );
        }
    }

    #[test]
    fn the_jobs_of_a_bad_repo_name_are_never_asked() {
        let github = GitHub::new();
        github
            .jobs
            .try_lock()
            .unwrap()
            .insert(7, json!([{ "status": "completed" }]));
        for bad in ["o", "o/..", "o/r/actions", "o/r?x=1"] {
            let answer = Ok(json!({ "jobs": [] }));
            assert_eq!(ask_jobs(&github, bad, 7, answer), (None, None), "{bad}");
        }
    }

    #[test]
    fn gh_is_found_without_the_path_of_a_terminal() {
        assert_eq!(
            gh_programs("windows", Some("C:\\Program Files")),
            ["gh", "C:\\Program Files\\GitHub CLI\\gh.exe"]
        );
        for (os, homebrew) in [
            ("macos", "/opt/homebrew/bin/gh"),
            ("macos", "/usr/local/bin/gh"),
            ("linux", "/home/linuxbrew/.linuxbrew/bin/gh"),
        ] {
            let programs = gh_programs(os, None);
            assert_eq!(programs[0], "gh");
            assert!(programs.iter().any(|p| p == homebrew), "{os}: {homebrew}");
        }
    }

    #[test]
    fn only_reads_are_allowed() {
        assert!(is_read_only("query Live { viewer { login } }"));
        assert!(is_read_only("\n  { viewer { login } }"));
        assert!(!is_read_only(
            "mutation { closeIssue(input: {}) { clientMutationId } }"
        ));
        assert!(!is_read_only("subscription { x }"));
        assert!(!is_read_only("fragment F on User { id } mutation { x }"));
    }

    #[test]
    fn an_answer_is_good_without_what_the_token_may_not_read() {
        let check =
            json!({ "type": "FORBIDDEN", "message": "Resource not accessible by personal access token" });
        let data = json!({ "r0": { "checks": [null] }, "r1": null });
        let answer = json!({ "data": data, "errors": [check] });
        assert_eq!(read_answer(answer).unwrap(), data);
        assert_eq!(read_answer(json!({ "data": data })).unwrap(), data);
    }

    #[test]
    fn an_answer_that_github_cut_short_is_an_error() {
        let limits = json!({ "type": "RESOURCE_LIMITS_EXCEEDED", "message": "Resource limits for this query exceeded." });
        let other = json!({ "type": "FORBIDDEN", "message": "No" });
        let refusal = |answer: Value| read_answer(answer).map_err(|e| (e.kind, e.message)).unwrap_err();
        // Most of the data is there, and nothing tells what is not.
        let answer = json!({ "data": { "r0": {} }, "errors": [other, limits] });
        let too_heavy = "Resource limits for this query exceeded".to_string();
        assert_eq!(refusal(answer), (ErrorKind::Github, too_heavy));

        let none = |kind: &str| json!({ "data": null, "errors": [{ "type": kind, "message": "Why" }] });
        assert_eq!(
            refusal(none("RATE_LIMITED")),
            (ErrorKind::RateLimited, "Why".into())
        );
        assert_eq!(refusal(none("FORBIDDEN")), (ErrorKind::Github, "Why".into()));
        assert_eq!(refusal(json!({})).1, "Empty answer from GitHub");
    }

    #[test]
    fn repo_names_cannot_reach_other_paths() {
        assert!(is_repo_name("Octo/sample_portfolio"));
        assert!(is_repo_name("o/a.b-c"));
        for bad in [
            "o",
            "o/",
            "/r",
            "o/r/actions",
            "o/..",
            "../user",
            "o/r?x=1",
            "o/r#x",
            "o/%2e",
        ] {
            assert!(!is_repo_name(bad), "{bad}");
        }
    }

    #[test]
    fn tells_a_rate_limit_from_a_refusal() {
        let mut headers = header::HeaderMap::new();
        assert!(!is_rate_limited(StatusCode::FORBIDDEN, &headers));
        headers.insert("x-ratelimit-remaining", "0".parse().unwrap());
        assert!(is_rate_limited(StatusCode::FORBIDDEN, &headers));
        assert!(!is_rate_limited(StatusCode::OK, &headers));
    }
}
