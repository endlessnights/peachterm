// Copyright 2026 Bakhti Baymukhamedov
// SPDX-License-Identifier: Apache-2.0

//! Import of an OpenSSH client configuration (`~/.ssh/config`).
//!
//! The file is only *read*: it becomes the same validated staging model as a
//! PeachTerm export, so preview, duplicate handling and the atomic commit are
//! shared. Nothing in it is executed. `ProxyCommand` (a shell command) and
//! `Match` conditions (which can run one) are never evaluated: a server that
//! depends on a `ProxyCommand` is reported and left out rather than imported as
//! a direct connection. Private keys are referenced by path, never read.

use super::fsio;
use super::profiles::{
    Fields, IncomingConnection, IncomingFolder, InvalidEntry, Parsed, clean_fields, is_local_path,
};
use crate::error::AppResult;
use crate::storage::connections::{AuthMethod, MAX_JUMPS};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use uuid::Uuid;

const MAX_FILE_BYTES: u64 = 1024 * 1024;
const MAX_FILES: usize = 64;
const MAX_INCLUDE_DEPTH: usize = 8;
const MAX_LINES: usize = 50_000;
const MAX_HOSTS: usize = 2_000;
const FOLDER_KEY: &str = "ssh-config";
const FOLDER_NAME: &str = "SSH config";

/// Settings PeachTerm does not take over but whose absence the user may notice.
const WORTH_MENTIONING: &[&str] = &[
    "LocalForward",
    "RemoteForward",
    "DynamicForward",
    "ForwardAgent",
    "ForwardX11",
    "RemoteCommand",
    "CertificateFile",
    "Match",
];

#[derive(Debug, Clone, PartialEq)]
enum Line {
    Host(Vec<String>),
    /// A `Match` block we do not evaluate (its settings never apply).
    Match {
        all: bool,
    },
    Option(String, Vec<String>),
    /// An included file starts / ends: its `Host` blocks do not leak out.
    Enter,
    Leave,
}

/// Split one line into words: `Key value`, `Key=value`, quotes, `#` comments.
fn words(line: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut started = false;
    let mut quote: Option<char> = None;
    for c in line.chars() {
        match quote {
            Some(q) if c == q => quote = None,
            Some(_) => current.push(c),
            None if c == '"' || (c == '\'' && !out.is_empty()) => {
                quote = Some(c);
                started = true;
            }
            None if c == '#' && !started => break,
            // `=` separates only the keyword from its value.
            None if c.is_whitespace() || (c == '=' && out.is_empty()) => {
                if started {
                    out.push(std::mem::take(&mut current));
                    started = false;
                }
            }
            None if c == '=' && out.len() == 1 && !started && current.is_empty() => {}
            None => {
                current.push(c);
                started = true;
            }
        }
    }
    if started {
        out.push(current);
    }
    out
}

/// `*` and `?` as in ssh_config(5).
fn glob(pattern: &str, text: &str) -> bool {
    let (p, t): (Vec<char>, Vec<char>) = (pattern.chars().collect(), text.chars().collect());
    let (mut pi, mut ti) = (0, 0);
    let mut star: Option<(usize, usize)> = None;
    while ti < t.len() {
        if pi < p.len() && (p[pi] == '?' || (p[pi] != '*' && p[pi] == t[ti])) {
            pi += 1;
            ti += 1;
        } else if pi < p.len() && p[pi] == '*' {
            star = Some((pi, ti));
            pi += 1;
        } else if let Some((sp, st)) = star {
            pi = sp + 1;
            ti = st + 1;
            star = Some((sp, st + 1));
        } else {
            return false;
        }
    }
    p[pi..].iter().all(|c| *c == '*')
}

fn host_matches(patterns: &[String], host: &str) -> bool {
    let mut hit = false;
    for p in patterns {
        match p.strip_prefix('!') {
            Some(negated) if glob(negated, host) => return false,
            Some(_) => {}
            None => hit |= glob(p, host),
        }
    }
    hit
}

struct Reader<'a> {
    home: &'a Path,
    files: usize,
    lines: Vec<Line>,
}

impl Reader<'_> {
    fn read(&mut self, path: &Path, depth: usize) -> AppResult<()> {
        self.files += 1;
        let bytes = fsio::read_capped(path, MAX_FILE_BYTES)?;
        let text = String::from_utf8_lossy(&bytes);
        for raw in text.trim_start_matches('\u{feff}').lines() {
            if self.lines.len() >= MAX_LINES {
                break;
            }
            let mut w = words(raw).into_iter();
            let Some(key) = w.next() else { continue };
            let args: Vec<String> = w.collect();
            match key.to_ascii_lowercase().as_str() {
                "host" => self.lines.push(Line::Host(args)),
                "match" => self.lines.push(Line::Match {
                    all: args.len() == 1 && args[0].eq_ignore_ascii_case("all"),
                }),
                "include" => {
                    for pattern in &args {
                        for file in self.included(pattern) {
                            if depth >= MAX_INCLUDE_DEPTH || self.files >= MAX_FILES {
                                break;
                            }
                            self.lines.push(Line::Enter);
                            // OpenSSH ignores unreadable includes as well.
                            let _ = self.read(&file, depth + 1);
                            self.lines.push(Line::Leave);
                        }
                    }
                }
                _ => self.lines.push(Line::Option(key, args)),
            }
        }
        Ok(())
    }

    /// Files an `Include` names: relative to `~/.ssh`, wildcards in the last part.
    fn included(&self, pattern: &str) -> Vec<PathBuf> {
        let path = match pattern.strip_prefix("~/") {
            Some(rest) => self.home.join(rest),
            None if Path::new(pattern).is_absolute() => PathBuf::from(pattern),
            None => self.home.join(".ssh").join(pattern),
        };
        // SECURITY: `\\server\share` would make Windows contact that server.
        if !is_local_path(&path.to_string_lossy()) || pattern.starts_with("\\\\") {
            return Vec::new();
        }
        let name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        if !name.contains(['*', '?']) {
            return vec![path];
        }
        let Some(dir) = path.parent() else {
            return Vec::new();
        };
        let mut found: Vec<PathBuf> = std::fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|e| {
                let n = e.file_name().to_string_lossy().into_owned();
                glob(&name, &n) && !n.starts_with('.')
            })
            .map(|e| e.path())
            .filter(|p| p.is_file())
            .collect();
        found.sort();
        found
    }
}

/// First value wins, like OpenSSH.
type Options = HashMap<String, Vec<String>>;

fn options_for(lines: &[Line], host: &str) -> Options {
    let mut out = Options::new();
    let mut active = true;
    // (activity outside the current file) — an include inside a block that does
    // not apply can never apply either.
    let mut outer: Vec<bool> = Vec::new();
    for line in lines {
        let parent = outer.last().copied().unwrap_or(true);
        match line {
            Line::Enter => outer.push(active),
            Line::Leave => active = outer.pop().unwrap_or(true),
            Line::Host(patterns) => active = parent && host_matches(patterns, host),
            Line::Match { all } => active = parent && *all,
            Line::Option(key, args) if active && !args.is_empty() => {
                out.entry(key.to_ascii_lowercase())
                    .or_insert_with(|| args.clone());
            }
            Line::Option(..) => {}
        }
    }
    out
}

fn first<'a>(o: &'a Options, key: &str) -> Option<&'a str> {
    o.get(key).and_then(|v| v.first()).map(String::as_str)
}

fn is_none(value: &str) -> bool {
    value.eq_ignore_ascii_case("none")
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct Hop {
    user: Option<String>,
    host: String,
    port: Option<i64>,
}

/// `[user@]host[:port]` or `ssh://[user@]host[:port]`.
fn parse_hop(text: &str) -> Option<Hop> {
    let text = text.trim();
    let text = text.strip_prefix("ssh://").unwrap_or(text);
    let text = text.trim_end_matches('/');
    let (user, rest) = match text.rsplit_once('@') {
        Some((u, r)) => (Some(u.to_owned()), r),
        None => (None, text),
    };
    let (host, port) = if let Some(inner) = rest.strip_prefix('[') {
        let (h, tail) = inner.split_once(']')?;
        (h, tail.strip_prefix(':'))
    } else {
        match rest.split_once(':') {
            // more than one colon: a bare IPv6 address
            Some((_, p)) if p.contains(':') => (rest, None),
            Some((h, p)) => (h, Some(p)),
            None => (rest, None),
        }
    };
    let port = port
        .map(|p| p.parse().ok())
        .map_or(Some(None), |p: Option<i64>| p.map(Some))?;
    (!host.is_empty()).then(|| Hop {
        user,
        host: host.to_owned(),
        port,
    })
}

/// The one harmless spelling of `ProxyCommand`: `ssh -W %h:%p bastion`.
fn proxy_command_jump(args: &[String]) -> Option<String> {
    let mut words = args.iter().flat_map(|a| a.split_whitespace());
    if words.next()? != "ssh" {
        return None;
    }
    let mut dest = None;
    let mut forwards = false;
    while let Some(w) = words.next() {
        match w {
            "-q" => {}
            "-W" => forwards = matches!(words.next()?, "%h:%p" | "[%h]:%p"),
            _ if w.starts_with('-') || dest.is_some() => return None,
            _ => dest = Some(w.to_owned()),
        }
    }
    dest.filter(|_| forwards)
}

struct Builder<'a> {
    lines: &'a [Line],
    home: &'a Path,
    ids: HashMap<String, Uuid>,
    /// Jump hosts that exist only as `user@host` in a `ProxyJump`.
    extra: HashMap<(Hop, Option<Uuid>), Uuid>,
    nodes: Vec<IncomingConnection>,
    names: HashMap<Uuid, String>,
}

impl Builder<'_> {
    fn key_path(&self, raw: &str, alias: &str, host: &str, user: &str) -> Option<String> {
        if is_none(raw) || raw.contains("${") {
            return None;
        }
        let mut out = String::new();
        let mut chars = raw.chars();
        while let Some(c) = chars.next() {
            if c != '%' {
                out.push(c);
                continue;
            }
            match chars.next()? {
                '%' => out.push('%'),
                'd' => out.push_str(&self.home.to_string_lossy()),
                'h' => out.push_str(host),
                'n' => out.push_str(alias),
                'r' => out.push_str(user),
                _ => return None,
            }
        }
        let path = match out.strip_prefix("~/").or_else(|| out.strip_prefix("~\\")) {
            Some(rest) => rest
                .split(['/', '\\'])
                .fold(self.home.to_path_buf(), |p, part| p.join(part)),
            None => PathBuf::from(&out),
        };
        path.is_absolute()
            .then(|| path.to_string_lossy().into_owned())
    }

    /// One profile from the options that apply to `alias`.
    fn profile(
        &self,
        alias: &str,
        o: &Options,
        hop: Option<&Hop>,
    ) -> Result<IncomingConnection, String> {
        let host = first(o, "hostname")
            .map(|h| h.replace("%h", alias).replace("%%", "%"))
            .unwrap_or_else(|| alias.to_owned());
        let user = hop
            .and_then(|h| h.user.clone())
            .or_else(|| first(o, "user").map(str::to_owned))
            .unwrap_or_default();
        if user == "git" {
            return Err("a Git account, not a terminal".into());
        }
        let port = match hop.and_then(|h| h.port) {
            Some(p) => p,
            None => match first(o, "port") {
                Some(p) => p.parse().map_err(|_| "invalid port".to_owned())?,
                None => 22,
            },
        };
        let named_key =
            first(o, "identityfile").and_then(|raw| self.key_path(raw, alias, &host, &user));
        let default_key = || {
            ["id_ed25519", "id_ecdsa", "id_rsa"]
                .iter()
                .map(|n| self.home.join(".ssh").join(n))
                .find(|p| p.is_file())
                .map(|p| p.to_string_lossy().into_owned())
        };
        let no_keys =
            first(o, "pubkeyauthentication").is_some_and(|v| v.eq_ignore_ascii_case("no"));
        let preferred = first(o, "preferredauthentications").unwrap_or("");
        let (auth, key_path) = if no_keys || preferred.starts_with("password") {
            (AuthMethod::Password, None)
        } else if preferred.starts_with("keyboard-interactive") {
            (AuthMethod::KeyboardInteractive, None)
        } else if o.contains_key("identityfile") && named_key.is_some() {
            (AuthMethod::PublicKey, named_key)
        } else if let Some(key) = default_key() {
            (AuthMethod::PublicKey, Some(key))
        } else {
            (AuthMethod::Password, None)
        };
        let timeout = first(o, "connecttimeout")
            .and_then(|t| t.parse().ok())
            .filter(|t| (1..=300).contains(t))
            .unwrap_or(15);
        let name: String = alias
            .chars()
            .take(crate::storage::connections::MAX_NAME)
            .collect();
        let clean = clean_fields(Fields {
            name: &name,
            host: &host,
            port,
            username: &user,
            timeout_secs: timeout,
            key_path: key_path.as_deref(),
            initial_directory: None,
        })?;
        Ok(IncomingConnection {
            id_hint: None,
            stable_hint: None,
            name: clean.name,
            host: clean.host,
            port: clean.port,
            username: clean.username,
            auth,
            key_path: clean.key_path,
            save_password: false,
            timeout_secs: clean.timeout_secs,
            initial_directory: None,
            folder: Some(FOLDER_KEY.to_owned()),
            order: 0,
            created_at: None,
            updated_at: None,
            jump: None,
            production: false,
            color: None,
        })
    }

    /// The jump host a server with options `o` needs, creating profiles for
    /// hosts that are only mentioned in `ProxyJump`.
    fn jump(&mut self, o: &Options, depth: usize) -> Result<Option<Uuid>, String> {
        if depth > MAX_JUMPS {
            return Err("the jump hosts form a loop or the chain is too long".into());
        }
        let route = match first(o, "proxyjump") {
            Some(j) if is_none(j) => return Ok(None),
            Some(j) => j.to_owned(),
            None => match o.get("proxycommand") {
                Some(args) if !args.first().is_some_and(|a| is_none(a)) => proxy_command_jump(args)
                    .ok_or("it needs a ProxyCommand, which PeachTerm does not run")?,
                _ => return Ok(None),
            },
        };
        let mut previous: Option<Uuid> = None;
        for part in route.split(',').filter(|p| !p.trim().is_empty()) {
            let hop = parse_hop(part).ok_or("its ProxyJump is not understood")?;
            let plain = hop.user.is_none() && hop.port.is_none();
            // Reached first and written as a known alias: that very profile.
            if plain
                && previous.is_none()
                && let Some(id) = self.ids.get(&hop.host)
            {
                previous = Some(*id);
                continue;
            }
            let key = (hop.clone(), previous);
            if let Some(id) = self.extra.get(&key) {
                previous = Some(*id);
                continue;
            }
            let options = options_for(self.lines, &hop.host);
            let mut node = self.profile(&hop.host, &options, Some(&hop))?;
            node.jump = match previous {
                Some(id) => Some(id),
                None => self.jump(&options, depth + 1)?,
            };
            let mut name = if hop.user.is_some() {
                format!("{}@{}", node.username, hop.host)
            } else {
                hop.host
            };
            if let Some(via) = previous.and_then(|p| self.names.get(&p)) {
                name = format!("{name} (via {via})");
            }
            node.name = name
                .chars()
                .take(crate::storage::connections::MAX_NAME)
                .collect();
            let id = Uuid::new_v4();
            node.stable_hint = Some(id);
            self.names.insert(id, node.name.clone());
            self.extra.insert(key, id);
            self.nodes.push(node);
            previous = Some(id);
        }
        Ok(previous)
    }
}

/// Read `path` (and what it includes) into the staging model.
pub fn parse(path: &Path, home: &Path) -> AppResult<Parsed> {
    let mut reader = Reader {
        home,
        files: 0,
        lines: Vec::new(),
    };
    reader.read(path, 0)?;
    let lines = reader.lines;

    let mut parsed = Parsed::default();
    for line in &lines {
        let key = match line {
            Line::Match { .. } => "Match",
            Line::Option(key, _) => key.as_str(),
            _ => continue,
        };
        if let Some(known) = WORTH_MENTIONING
            .iter()
            .find(|k| k.eq_ignore_ascii_case(key))
        {
            parsed.unsupported_fields.insert((*known).to_owned());
        }
    }

    // Only names that can be typed after `ssh` are servers; patterns are defaults.
    let mut aliases: Vec<String> = Vec::new();
    let mut seen = HashSet::new();
    for line in &lines {
        let Line::Host(patterns) = line else { continue };
        for p in patterns {
            if !p.contains(['*', '?', '!']) && seen.insert(p.clone()) && aliases.len() < MAX_HOSTS {
                aliases.push(p.clone());
            }
        }
    }
    let ids: HashMap<String, Uuid> = aliases
        .iter()
        .map(|a| (a.clone(), Uuid::new_v4()))
        .collect();
    let mut b = Builder {
        lines: &lines,
        home,
        names: ids.iter().map(|(a, id)| (*id, a.clone())).collect(),
        ids,
        extra: HashMap::new(),
        nodes: Vec::new(),
    };
    let mut refused: Vec<(String, String)> = Vec::new();
    for alias in &aliases {
        let options = options_for(&lines, alias);
        let built = b.profile(alias, &options, None).and_then(|mut c| {
            c.jump = b.jump(&options, 0)?;
            c.stable_hint = b.ids.get(alias).copied();
            Ok(c)
        });
        match built {
            Ok(c) => b.nodes.push(c),
            Err(reason) => refused.push((alias.clone(), reason)),
        }
    }

    // A server whose route is broken is left out: it must not become direct.
    let mut nodes = b.nodes;
    loop {
        let jumps: HashMap<Uuid, Option<Uuid>> = nodes
            .iter()
            .filter_map(|c| c.stable_hint.map(|id| (id, c.jump)))
            .collect();
        let problem = |c: &IncomingConnection| -> Option<&'static str> {
            let mut cursor = c.jump;
            let mut hops = 0;
            while let Some(id) = cursor {
                hops += 1;
                if hops > MAX_JUMPS || Some(id) == c.stable_hint {
                    return Some("the jump hosts form a loop or the chain is too long");
                }
                match jumps.get(&id) {
                    Some(next) => cursor = *next,
                    None => return Some("its jump host cannot be imported"),
                }
            }
            None
        };
        let bad: Vec<(Uuid, &str)> = nodes
            .iter()
            .filter_map(|c| Some((c.stable_hint?, problem(c)?)))
            .collect();
        if bad.is_empty() {
            break;
        }
        nodes.retain(|c| {
            let hit = bad.iter().find(|(id, _)| Some(*id) == c.stable_hint);
            if let Some((_, reason)) = hit {
                refused.push((c.name.clone(), (*reason).to_owned()));
            }
            hit.is_none()
        });
    }

    for (index, c) in nodes.iter_mut().enumerate() {
        c.order = index as i64;
    }
    parsed.invalid = refused
        .into_iter()
        .enumerate()
        .map(|(index, (alias, reason))| InvalidEntry {
            kind: "host",
            index,
            reason: format!("{alias}: {reason}"),
        })
        .collect();
    if !nodes.is_empty() {
        parsed.incoming.folders.push(IncomingFolder {
            key: FOLDER_KEY.to_owned(),
            parent: None,
            name: FOLDER_NAME.to_owned(),
            expanded: true,
            order: 0,
            id_hint: None,
            color: None,
        });
    }
    parsed.incoming.connections = nodes;
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Home(tempfile::TempDir);
    impl Home {
        fn new() -> Self {
            let dir = tempfile::tempdir().unwrap();
            std::fs::create_dir(dir.path().join(".ssh")).unwrap();
            Home(dir)
        }
        fn write(&self, name: &str, text: &str) -> PathBuf {
            let p = self.0.path().join(".ssh").join(name);
            std::fs::create_dir_all(p.parent().unwrap()).unwrap();
            std::fs::write(&p, text).unwrap();
            p
        }
        fn parse(&self, text: &str) -> Parsed {
            parse(&self.write("config", text), self.0.path()).unwrap()
        }
    }

    fn get<'a>(p: &'a Parsed, name: &str) -> &'a IncomingConnection {
        p.incoming
            .connections
            .iter()
            .find(|c| c.name == name)
            .unwrap_or_else(|| panic!("{name} missing: {:?} / {:?}", p.incoming, p.invalid))
    }

    fn route(p: &Parsed, name: &str) -> Vec<String> {
        let mut out = Vec::new();
        let mut cursor = get(p, name).jump;
        while let Some(id) = cursor {
            let c = p
                .incoming
                .connections
                .iter()
                .find(|c| c.stable_hint == Some(id))
                .unwrap();
            out.push(c.name.clone());
            cursor = c.jump;
        }
        out
    }

    #[test]
    fn hosts_defaults_and_first_value_wins() {
        let h = Home::new();
        let p = h.parse(
            "# comment\r\n\
             Host web web2\n  HostName=%h.example.org\n  User deploy # trailing\n  Port 2222\n\
             Host db\n  HostName \"2001:db8::5\"\n  IdentityFile ~/.ssh/db key\n\
             Host spaced\n  IdentityFile \"~/.ssh/my key\"\n  ConnectTimeout 40\n\
             Host *\n  User fallback\n  Port 22\n  ServerAliveInterval 30\n",
        );
        assert!(p.invalid.is_empty(), "{:?}", p.invalid);
        assert_eq!(p.incoming.connections.len(), 4, "patterns are not servers");
        let web = get(&p, "web");
        assert_eq!(
            (web.host.as_str(), web.port, web.username.as_str()),
            ("web.example.org", 2222, "deploy")
        );
        assert_eq!(get(&p, "web2").host, "web2.example.org");
        assert_eq!(web.auth, AuthMethod::Password, "no key anywhere");
        let db = get(&p, "db");
        assert_eq!(
            (db.host.as_str(), db.username.as_str()),
            ("2001:db8::5", "fallback")
        );
        let spaced = get(&p, "spaced");
        assert_eq!(spaced.auth, AuthMethod::PublicKey);
        let key = Path::new(spaced.key_path.as_deref().unwrap());
        assert_eq!(key, h.0.path().join(".ssh").join("my key"));
        assert_eq!(spaced.timeout_secs, 40);
        assert_eq!(p.incoming.folders[0].name, "SSH config");
        assert!(
            p.unsupported_fields.is_empty(),
            "harmless options are not reported"
        );
    }

    #[test]
    fn a_default_key_is_used_when_the_config_names_none() {
        let h = Home::new();
        h.write("id_ed25519", "not really a key");
        let p = h.parse("Host a\nHost b\n  PubkeyAuthentication no\n");
        assert_eq!(get(&p, "a").auth, AuthMethod::PublicKey);
        assert!(
            get(&p, "a")
                .key_path
                .as_deref()
                .unwrap()
                .ends_with("id_ed25519")
        );
        assert_eq!(get(&p, "b").auth, AuthMethod::Password);
    }

    #[test]
    fn proxy_jump_becomes_a_chain_of_profiles() {
        let h = Home::new();
        let p = h.parse(
            "Host bastion\n  HostName bastion.example.org\n  User root\n\
             Host inner\n  HostName 10.0.0.10\n  ProxyJump bastion\n\
             Host literal\n  HostName 10.0.0.11\n  ProxyJump root@198.51.100.7:2200\n\
             Host literal2\n  HostName 10.0.0.12\n  ProxyJump root@198.51.100.7:2200\n\
             Host far\n  HostName 10.9.0.1\n  ProxyJump bastion,mid.example.org\n\
             Host old\n  HostName 10.0.0.13\n  ProxyCommand ssh -q -W %h:%p bastion\n\
             Host off\n  ProxyJump none\n",
        );
        assert!(p.invalid.is_empty(), "{:?}", p.invalid);
        assert_eq!(route(&p, "inner"), ["bastion"]);
        assert_eq!(route(&p, "literal"), ["root@198.51.100.7"]);
        assert_eq!(
            get(&p, "literal").jump,
            get(&p, "literal2").jump,
            "one shared profile"
        );
        let literal = get(&p, "root@198.51.100.7");
        assert_eq!((literal.port, literal.username.as_str()), (2200, "root"));
        assert_eq!(
            route(&p, "far"),
            ["mid.example.org (via bastion)", "bastion"]
        );
        assert_eq!(route(&p, "old"), ["bastion"]);
        assert!(route(&p, "off").is_empty());
    }

    #[test]
    fn servers_with_a_route_we_cannot_follow_are_left_out_not_made_direct() {
        let h = Home::new();
        let p = h.parse(
            "Host cloud\n  HostName 10.0.0.1\n  ProxyCommand cloudflared access ssh --hostname %h\n\
             Host behind\n  HostName 10.0.0.2\n  ProxyJump cloud\n\
             Host a\n  ProxyJump b\n\
             Host b\n  ProxyJump a\n\
             Host self\n  ProxyJump self\n\
             Host github.com\n  User git\n\
             Host fine\n  HostName fine.example.org\n",
        );
        let names: Vec<_> = p
            .incoming
            .connections
            .iter()
            .map(|c| c.name.as_str())
            .collect();
        assert_eq!(names, ["fine"]);
        assert_eq!(p.invalid.len(), 6);
        let all: String = p.invalid.iter().map(|i| i.reason.clone() + "\n").collect();
        assert!(all.contains("cloud: it needs a ProxyCommand"));
        assert!(all.contains("behind: its jump host cannot be imported"));
        assert!(all.contains("github.com: a Git account"));
        assert!(!all.contains("cloudflared"), "commands are never echoed");
    }

    #[test]
    fn includes_are_followed_and_stay_inside_their_block() {
        let h = Home::new();
        h.write("conf.d/10-a", "Host from-a\n  User one\n");
        h.write(
            "conf.d/20-b",
            "User leaked-from-b\nHost from-b\n  User two\n",
        );
        h.write("loop", "Include loop\nHost looped\n");
        let p = h.parse(
            "Include conf.d/* loop missing\n\
             Host main\n  User three\n\
             Host never\n  Include conf.d/10-a\n",
        );
        assert_eq!(get(&p, "from-a").username, "one");
        assert_eq!(
            get(&p, "main").username,
            "leaked-from-b",
            "first value wins, as in OpenSSH"
        );
        assert!(p.incoming.connections.iter().any(|c| c.name == "looped"));
    }

    #[test]
    fn network_includes_match_blocks_and_forwards_are_not_acted_on() {
        let h = Home::new();
        let p = h.parse(
            "Include //attacker/share/config \\\\attacker\\share\\config\n\
             Host a\n  LocalForward 3000 127.0.0.1:3000\n  ForwardAgent yes\n\
             Match exec \"touch /tmp/should-never-exist-peachterm\"\n  User evil\n",
        );
        assert_eq!(get(&p, "a").username, "");
        let fields: Vec<_> = p.unsupported_fields.iter().map(String::as_str).collect();
        assert_eq!(fields, ["ForwardAgent", "LocalForward", "Match"]);
        assert!(!Path::new("/tmp/should-never-exist-peachterm").exists());
    }

    #[test]
    fn hops_and_patterns_are_understood() {
        let hop = |t: &str| parse_hop(t).map(|h| (h.user, h.host, h.port));
        assert_eq!(hop("h"), Some((None, "h".into(), None)));
        assert_eq!(
            hop("u@h:22"),
            Some((Some("u".into()), "h".into(), Some(22)))
        );
        assert_eq!(
            hop("ssh://u@h:22/"),
            Some((Some("u".into()), "h".into(), Some(22)))
        );
        assert_eq!(
            hop("[2001:db8::1]:2200"),
            Some((None, "2001:db8::1".into(), Some(2200)))
        );
        assert_eq!(hop("2001:db8::1"), Some((None, "2001:db8::1".into(), None)));
        assert_eq!(hop("h:x"), None);
        assert_eq!(hop(""), None);
        assert!(glob("*.example.org", "a.example.org") && glob("h?st", "host"));
        assert!(!glob("*.example.org", "example.org"));
        let pats = ["*".to_owned(), "!bastion".to_owned()];
        assert!(host_matches(&pats, "x") && !host_matches(&pats, "bastion"));
    }
}
