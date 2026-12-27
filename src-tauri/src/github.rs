//! Everything the app asks GitHub by itself goes through here. Only reads are possible, and the token never leaves Rust.
//! The one write is in `feedback.rs`, and only a click on Submit starts it.

use std::collections::HashMap;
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
}

fn is_rate_limited(status: StatusCode, headers: &header::HeaderMap) -> bool {
    status == StatusCode::TOO_MANY_REQUESTS
        || (status == StatusCode::FORBIDDEN
            && (headers.contains_key(header::RETRY_AFTER)
                || headers.get("x-ratelimit-remaining").is_some_and(|v| v == "0")))
}

/// Runs GitHub CLI, without a shell and without a window. An error only means that it was not found.
pub(crate) fn run_gh(args: &[&str]) -> Result<Output, Error> {
    // The app may have started before gh was added to PATH.
    let installed = std::env::var("ProgramFiles").map(|p| format!("{p}\\GitHub CLI\\gh.exe"));
    for program in std::iter::once("gh".to_string()).chain(installed) {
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

fn is_repo_name(repo: &str) -> bool {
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
    let answer: Value = response.json().await?;
    // One unreadable repo must not hide the others, so errors only matter when there is no data.
    if answer["data"].is_null() {
        let first = &answer["errors"][0];
        let kind = if first["type"] == "RATE_LIMITED" || first["type"] == "RATE_LIMIT" {
            ErrorKind::RateLimited
        } else {
            ErrorKind::Github
        };
        let message = first["message"].as_str().unwrap_or("Empty answer from GitHub");
        return Err(Error::new(kind, message));
    }
    Ok(answer["data"].clone())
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

#[cfg(test)]
mod tests {
    use super::*;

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
