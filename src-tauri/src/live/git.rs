//! Which repo of GitHub a folder is a checkout of, and on which branch. Read from the files of git, which never starts.

use std::fs;
use std::path::{Path, PathBuf};

use crate::github::is_repo_name;

#[derive(Debug, PartialEq)]
pub struct Checkout {
    /// "owner/name", when `origin` is on GitHub.
    pub repo: Option<String>,
    /// None on a detached HEAD.
    pub branch: Option<String>,
}

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub struct Changes {
    target: String,
    additions: usize,
    deletions: usize,
    files: usize,
    ahead: usize,
    behind: usize,
}

/// Compare the whole worktree with a named ref. No network, external Git commands or index writes.
pub fn changes(cwd: &Path, target: &str) -> Option<Changes> {
    if target.is_empty() || target.len() > 255 || target.contains('\0') {
        return None;
    }
    let repo = git2::Repository::discover(cwd).ok()?;
    let reference = repo
        .find_reference(&format!("refs/remotes/origin/{target}"))
        .or_else(|_| repo.find_reference(&format!("refs/heads/{target}")))
        .ok()?;
    let base = reference.peel_to_commit().ok()?;
    let head = repo.head().ok()?.peel_to_commit().ok()?;
    let (ahead, behind) = repo.graph_ahead_behind(head.id(), base.id()).ok()?;
    let mut options = git2::DiffOptions::new();
    options
        .include_untracked(true)
        .recurse_untracked_dirs(true)
        .show_untracked_content(true)
        .ignore_submodules(true);
    let diff = repo
        .diff_tree_to_workdir_with_index(Some(&base.tree().ok()?), Some(&mut options))
        .ok()?;
    let stats = diff.stats().ok()?;
    Some(Changes {
        target: target.into(),
        additions: stats.insertions(),
        deletions: stats.deletions(),
        files: stats.files_changed(),
        ahead,
        behind,
    })
}

#[test]
fn compare_staged_unstaged_and_new_files_with_target() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let repo = git2::Repository::init(root).unwrap();
    let mut index = repo.index().unwrap();
    fs::write(root.join("tracked"), "old\n").unwrap();
    index.add_path(Path::new("tracked")).unwrap();
    index.write().unwrap();
    let tree = repo.find_tree(index.write_tree().unwrap()).unwrap();
    let who = git2::Signature::now("test", "test@example.com").unwrap();
    let id = repo.commit(Some("HEAD"), &who, &who, "base", &tree, &[]).unwrap();
    repo.reference("refs/remotes/origin/debug", id, true, "base")
        .unwrap();
    fs::write(root.join("staged"), "added\n").unwrap();
    index.add_path(Path::new("staged")).unwrap();
    index.write().unwrap();
    fs::write(root.join("tracked"), "new\n").unwrap();
    fs::write(root.join("untracked"), "one\ntwo\n").unwrap();
    let result = changes(root, "debug").unwrap();
    assert_eq!((result.additions, result.deletions, result.files), (4, 1, 3));
    assert!(changes(root, "missing").is_none());
    assert!(changes(root, "debug~1").is_none());
}

/// The checkout that a folder is in. A worktree has the remotes of its main checkout and a branch of its own.
pub fn checkout(cwd: &Path) -> Option<Checkout> {
    if !cwd.is_absolute() || is_network_path(cwd.to_str()?) {
        return None;
    }
    let git = cwd
        .ancestors()
        .map(|dir| dir.join(".git"))
        .find(|git| git.exists())?;
    let own = if git.is_dir() {
        git
    } else {
        let text = fs::read_to_string(&git).ok()?;
        resolve(git.parent()?, text.trim().strip_prefix("gitdir:")?)
    };
    let common = fs::read_to_string(own.join("commondir"))
        .map(|text| resolve(&own, &text))
        .unwrap_or(own.clone());
    let config = fs::read_to_string(common.join("config")).unwrap_or_default();
    let head = fs::read_to_string(own.join("HEAD")).unwrap_or_default();
    Some(Checkout {
        repo: origin(&config).and_then(repo_of),
        branch: branch_of(&head),
    })
}

/// Looking at a share of the network would be a request to another computer.
fn is_network_path(path: &str) -> bool {
    // Windows takes both slashes, even mixed.
    let path = path.replace('/', "\\");
    (path.starts_with("\\\\") && !path.starts_with("\\\\?\\")) || path.starts_with("\\\\?\\UNC\\")
}

fn resolve(base: &Path, path: &str) -> PathBuf {
    base.join(path.trim())
}

/// With the "reftable" format, HEAD holds a name that is not one: ".invalid".
fn branch_of(head: &str) -> Option<String> {
    let branch = head.trim().strip_prefix("ref: refs/heads/")?;
    (!branch.starts_with('.')).then(|| branch.to_string())
}

/// The address of `origin` in a git config.
fn origin(config: &str) -> Option<&str> {
    let mut is_origin = false;
    for line in config.lines().map(str::trim) {
        if line.starts_with('[') {
            is_origin = line.replace(' ', "") == "[remote\"origin\"]";
        } else if let Some((key, value)) = line.split_once('=').filter(|_| is_origin) {
            if key.trim().eq_ignore_ascii_case("url") {
                return Some(value.trim().trim_matches('"'));
            }
        }
    }
    None
}

/// "owner/name" for an address on GitHub, over https or ssh, with or without its scheme. It can hold a password, which
/// is left out.
pub fn repo_of(url: &str) -> Option<String> {
    let (scheme, address) = match url.trim().split_once("://") {
        Some((scheme, rest)) => (Some(scheme), rest),
        None => (None, url.trim()),
    };
    let slash = address.find('/').unwrap_or(address.len());
    let address = address[..slash]
        .rfind('@')
        .map_or(address, |at| &address[at + 1..]);
    let (host, path) = address.split_at(address.find([':', '/'])?);
    let host = host.to_ascii_lowercase();
    let is_ssh = scheme.map_or(path.starts_with(':'), |scheme| scheme.eq_ignore_ascii_case("ssh"));
    if !["github.com", "www.github.com", "ssh.github.com"].contains(&host.as_str())
        && !(is_ssh && is_ssh_alias(&host))
    {
        return None;
    }
    // After the host, ssh can have a port: "ssh.github.com:443/owner/name".
    let path = path[1..].trim_start_matches('/');
    let path = match path.split_once('/') {
        Some((port, rest)) if rest.contains('/') && port.chars().all(|c| c.is_ascii_digit()) => rest,
        _ => path,
    };
    let path = path.trim_end_matches('/');
    let repo = path.strip_suffix(".git").unwrap_or(path);
    is_repo_name(repo).then(|| repo.to_string())
}

/// "github.com-work" is how people name a second account in the config of ssh. With a dot after it, it is another site.
fn is_ssh_alias(host: &str) -> bool {
    host.strip_prefix("github.com-").is_some_and(|account| {
        !account.is_empty()
            && account
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))
    })
}

#[cfg(test)]
mod tests {
    use super::super::fixtures::Fixture;
    use super::*;

    fn found(repo: &str, branch: &str) -> Option<Checkout> {
        Some(Checkout {
            repo: Some(repo.into()),
            branch: Some(branch.into()),
        })
    }

    #[test]
    fn a_folder_inside_a_checkout_is_on_its_repo_and_branch() {
        let fixture = Fixture::new("claude");
        fs::create_dir_all(fixture.path("work/src/ui")).unwrap();
        assert_eq!(checkout(&fixture.path("work")), found("o/app", "debug"));
        assert_eq!(checkout(&fixture.path("work/src/ui")), found("o/app", "debug"));
        // It can be gone since, and its parents still tell.
        assert_eq!(checkout(&fixture.path("work/deleted")), found("o/app", "debug"));
        fixture.write("work/.git/HEAD", "1f0c3a\n");
        assert_eq!(checkout(&fixture.path("work")).unwrap().branch, None);
        assert_eq!(checkout(&fixture.path("home")), None);
        assert_eq!(checkout(Path::new("work")), None);
    }

    #[test]
    fn a_worktree_has_the_repo_of_its_main_checkout_and_its_own_branch() {
        let fixture = Fixture::new("claude");
        let own = fixture.path("work/.git/worktrees/side");
        fixture.write("work/.git/worktrees/side/HEAD", "ref: refs/heads/feature/a\n");
        fixture.write("work/.git/worktrees/side/commondir", "../..\n");
        fixture.write("side/.git", &format!("gitdir: {}\n", own.display()));
        assert_eq!(checkout(&fixture.path("side")), found("o/app", "feature/a"));
        // Newer versions of git can write a relative one.
        fixture.write("side/.git", "gitdir: ../work/.git/worktrees/side\n");
        assert_eq!(checkout(&fixture.path("side")), found("o/app", "feature/a"));
    }

    #[test]
    fn a_checkout_without_a_github_origin_has_no_repo() {
        let fixture = Fixture::new("claude");
        for config in [
            "",
            "[remote \"upstream\"]\nurl = https://github.com/o/app\n",
            "[remote \"origin\"]\nurl = https://gitlab.com/o/app\n",
        ] {
            fixture.write("work/.git/config", config);
            assert_eq!(checkout(&fixture.path("work")).unwrap().repo, None, "{config}");
        }
    }

    #[test]
    fn every_form_of_an_address_gives_the_same_repo() {
        for url in [
            "https://github.com/o/app",
            "https://github.com/o/app.git",
            "https://github.com/o/app/",
            "https://ann:secret@github.com/o/app.git",
            "https://GitHub.com/o/app",
            "git@github.com:o/app.git",
            "git@github.com-work:o/app.git",
            "git@github.com-my_work-2:o/app.git",
            "ssh://git@github.com-work/o/app.git",
            "ssh://git@github.com/o/app.git",
            "ssh://git@ssh.github.com:443/o/app.git",
            "github.com/o/app",
        ] {
            assert_eq!(repo_of(url).as_deref(), Some("o/app"), "{url}");
        }
        for url in [
            "",
            "/srv/git/app.git",
            "https://gitlab.com/o/app",
            "https://notgithub.com/o/app",
            "https://github.com.evil.dev/o/app",
            "git@github.com-evil.com:o/app.git",
            "ssh://git@github.com-evil.com/o/app.git",
            "git@github.com-:o/app.git",
            // Only ssh has such names.
            "https://github.com-evil.com/o/app",
            "https://github.com-work/o/app",
            "https://github.com/o",
            "https://github.com/o/app/tree/main",
            "https://evil.dev/@github.com/o/app",
        ] {
            assert_eq!(repo_of(url), None, "{url}");
        }
    }

    #[test]
    fn a_share_of_the_network_is_never_looked_at() {
        for path in [
            "\\\\server\\share\\app",
            "\\\\?\\UNC\\server\\share",
            "//server/share/app",
            "/\\server/share",
            "//?/UNC/server/share",
        ] {
            assert!(is_network_path(path), "{path}");
        }
        for path in [
            "C:\\app",
            "C:/app",
            "\\\\?\\C:\\app",
            "//?/C:/app",
            "/Users/ann/app",
        ] {
            assert!(!is_network_path(path), "{path}");
        }
    }
}
