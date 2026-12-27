//! The only write to GitHub: the feedback a user submits from the settings becomes an issue on agentdock.
//! `src/domain/feedback.ts` writes the same title and body for the link that replaces it when `gh` cannot.

use tauri::AppHandle;

use crate::github::{run_gh, Error, ErrorKind};

const REPO: &str = "ClementGeyer/agentdock";
const ISSUES: &str = "https://github.com/ClementGeyer/agentdock/issues/";
const CATEGORIES: [&str; 3] = ["Bug", "Feature", "Feedback"];
const MAX_MESSAGE: usize = 4000;
/// Without the category.
const MAX_TITLE: usize = 72;
/// What `gh` answers when it needs a login: see `gh help exit-codes`.
const NEEDS_LOGIN: i32 = 4;

#[derive(Debug, PartialEq)]
struct Issue {
    title: String,
    body: String,
}

impl Issue {
    /// Refuses what the page should not have sent. `gh` never starts for it.
    fn new(category: &str, message: &str, version: &str, os: &str) -> Result<Self, Error> {
        let message = message.trim();
        if !CATEGORIES.contains(&category) {
            return Err(Error::new(ErrorKind::Github, "Not a feedback category"));
        }
        if message.is_empty() || message.chars().count() > MAX_MESSAGE {
            return Err(Error::new(ErrorKind::Github, "The message is empty or too long"));
        }
        Ok(Self {
            title: format!("[{category}] {}", summary(message).unwrap_or(category.into())),
            body: format!("{message}\n\nAgentDock v{version} · {os}"),
        })
    }

    fn args(&self) -> [&str; 8] {
        [
            "issue",
            "create",
            "--repo",
            REPO,
            "--title",
            &self.title,
            "--body",
            &self.body,
        ]
    }
}

/// The first line with something to read, on one line and not too long.
fn summary(message: &str) -> Option<String> {
    let line = message.split(['\n', '\r']).map(clean).find(|l| !l.is_empty())?;
    if line.chars().count() <= MAX_TITLE {
        return Some(line);
    }
    let start: String = line.chars().take(MAX_TITLE - 1).collect();
    Some(format!("{}…", start.trim_end()))
}

fn clean(line: &str) -> String {
    let spaced = line.chars().map(|c| if c.is_whitespace() { ' ' } else { c });
    let visible: String = spaced.filter(|c| !c.is_control()).collect();
    visible.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The address of the new issue, from what `gh` printed. What it says when it fails can hold local paths, so it stays
/// here.
fn created(code: Option<i32>, stdout: &str) -> Result<String, Error> {
    match code {
        Some(0) => issue_url(stdout)
            .map(String::from)
            .ok_or_else(|| Error::new(ErrorKind::Github, "gh did not say which issue it created")),
        Some(NEEDS_LOGIN) => Err(Error::new(ErrorKind::SignedOut, "gh is not signed in")),
        _ => Err(Error::new(ErrorKind::Github, "gh could not create the issue")),
    }
}

fn issue_url(stdout: &str) -> Option<&str> {
    let url = stdout.trim();
    let number = url.strip_prefix(ISSUES)?;
    (!number.is_empty() && number.chars().all(|c| c.is_ascii_digit())).then_some(url)
}

#[tauri::command]
pub async fn submit_feedback(app: AppHandle, category: String, message: String) -> Result<String, Error> {
    let version = app.package_info().version.to_string();
    let issue = Issue::new(&category, &message, &version, std::env::consts::OS)?;
    tauri::async_runtime::spawn_blocking(move || {
        let output = run_gh(&issue.args())?;
        created(output.status.code(), &String::from_utf8_lossy(&output.stdout))
    })
    .await
    .map_err(|_| Error::new(ErrorKind::Github, "gh could not create the issue"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn issue(category: &str, message: &str) -> Option<Issue> {
        Issue::new(category, message, "1.2.3", "windows").ok()
    }

    fn title(message: &str) -> String {
        issue("Bug", message).expect(message).title
    }

    #[test]
    fn only_the_three_categories_are_accepted() {
        for category in CATEGORIES {
            let title = issue(category, "Hello").expect(category).title;
            assert_eq!(title, format!("[{category}] Hello"));
        }
        for bad in ["", "bug", "BUG", " Bug", "Bug ", "Question", "Bug] [Feature"] {
            assert_eq!(issue(bad, "Hello"), None, "{bad}");
        }
    }

    #[test]
    fn a_message_needs_words() {
        for bad in ["", " ", "\n\t \r\n", "\u{a0}\u{2003}"] {
            assert_eq!(issue("Bug", bad), None, "{bad:?}");
        }
    }

    #[test]
    fn a_message_has_at_most_4000_characters_whatever_their_size() {
        for c in ["a", "é", "🙂"] {
            assert!(issue("Bug", &c.repeat(4000)).is_some(), "{c}");
            assert!(issue("Bug", &c.repeat(4001)).is_none(), "{c}");
        }
        // The spaces around it do not count.
        assert!(issue("Bug", &format!("\n {} \n", "a".repeat(4000))).is_some());
    }

    /// The same table as in `feedback.test.ts`.
    #[test]
    fn the_title_is_the_first_line_with_something_to_read() {
        for (message, expected) in [
            ("The bar is gone", "[Bug] The bar is gone"),
            ("\n  \n  Second line \nThird", "[Bug] Second line"),
            ("One\r\nTwo", "[Bug] One"),
            ("One\rTwo", "[Bug] One"),
            ("a\t b \u{a0}\u{2003} c", "[Bug] a b c"),
            ("a\u{0}b\u{1b}[31m\u{7f}\u{9f}c", "[Bug] ab[31mc"),
            ("a \u{7} b", "[Bug] a b"),
            // Nothing to read on the first line, then nowhere.
            ("\u{7}\u{8}\nReal words", "[Bug] Real words"),
            ("\u{7}\u{8}", "[Bug] Bug"),
            // Nothing here is for a shell.
            (
                "\"; rm -rf ~ & $(whoami) `x`",
                "[Bug] \"; rm -rf ~ & $(whoami) `x`",
            ),
            ("--label bug", "[Bug] --label bug"),
        ] {
            assert_eq!(title(message), expected, "{message:?}");
        }
    }

    #[test]
    fn a_long_title_is_cut_between_two_characters() {
        for c in ["a", "é", "🙂"] {
            assert_eq!(title(&c.repeat(72)), format!("[Bug] {}", c.repeat(72)));
            assert_eq!(title(&c.repeat(73)), format!("[Bug] {}…", c.repeat(71)));
        }
        let spaced = format!("{} {}", "a".repeat(70), "b".repeat(9));
        assert_eq!(title(&spaced), format!("[Bug] {}…", "a".repeat(70)));
    }

    #[test]
    fn the_body_is_the_message_then_the_version_and_the_system() {
        let body = issue("Feature", "  One\n\n<b>Two</b>  \n").expect("valid").body;
        assert_eq!(body, "One\n\n<b>Two</b>\n\nAgentDock v1.2.3 · windows");
    }

    #[test]
    fn gh_gets_each_text_as_one_argument() {
        let issue = issue("Bug", "It's \"broken\"\n--label x").expect("valid");
        assert_eq!(
            issue.args(),
            [
                "issue",
                "create",
                "--repo",
                "ClementGeyer/agentdock",
                "--title",
                "[Bug] It's \"broken\"",
                "--body",
                "It's \"broken\"\n--label x\n\nAgentDock v1.2.3 · windows",
            ]
        );
    }

    #[test]
    fn only_the_address_of_an_agentdock_issue_is_returned() {
        let url = "https://github.com/ClementGeyer/agentdock/issues/123";
        assert_eq!(issue_url(url), Some(url));
        assert_eq!(issue_url(&format!("  {url}\r\n")), Some(url));
        for bad in [
            "",
            "https://github.com/ClementGeyer/agentdock/issues/",
            "https://github.com/ClementGeyer/agentdock/issues/new",
            "https://github.com/ClementGeyer/agentdock/issues/12a",
            "https://github.com/ClementGeyer/agentdock/issues/１２",
            "https://github.com/ClementGeyer/agentdock/issues/12/edit",
            "https://github.com/ClementGeyer/agentdock/issues/12?x=1",
            "https://github.com/ClementGeyer/agentdock/issues/12#x",
            "https://github.com/ClementGeyer/agentdock/issues/12\nhttps://evil.example",
            "Created https://github.com/ClementGeyer/agentdock/issues/12",
            "https://github.com/ClementGeyer/agentdock/pull/12",
            "https://github.com/ClementGeyer/other/issues/12",
            "https://github.com/someone/agentdock/issues/12",
            "https://github.com.evil.example/ClementGeyer/agentdock/issues/12",
            "https://evil.example/ClementGeyer/agentdock/issues/12",
            "http://github.com/ClementGeyer/agentdock/issues/12",
        ] {
            assert_eq!(issue_url(bad), None, "{bad}");
        }
    }

    #[test]
    fn a_failure_says_nothing_of_what_gh_printed() {
        let url = "https://github.com/ClementGeyer/agentdock/issues/9";
        assert_eq!(created(Some(0), url).ok().as_deref(), Some(url));
        // Even with an address: gh failed.
        for (code, output, expected) in [
            (
                Some(0),
                "C:\\Users\\someone\\secret",
                "gh did not say which issue it created",
            ),
            (Some(1), url, "gh could not create the issue"),
            (Some(4), "C:\\Users\\someone\\secret", "gh is not signed in"),
            (None, url, "gh could not create the issue"),
        ] {
            let error = serde_json::to_value(created(code, output).unwrap_err()).unwrap();
            assert_eq!(error["message"], expected);
            assert_eq!(
                error["kind"],
                if code == Some(4) { "signedOut" } else { "github" }
            );
        }
    }
}
