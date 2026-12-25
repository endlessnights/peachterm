# SSH terminal

Implemented in Rust (`russh`, `src-tauri/src/ssh/`) and rendered with xterm.js
(`src/features/terminal/`).

## Connecting

`ssh_open` creates a **new backend session** for a saved connection (every
reconnect is a new session with a new id). Steps, all inside Rust:

1. TCP connect (timeout from the connection), key exchange.
2. **Host key check before any credential is sent.** The key is compared with
   `known_hosts.json`:
   - known and equal: continue silently;
   - unknown: the UI asks _Trust and save_ / _Connect once_ / _Reject_;
   - **changed**: the UI shows both fingerprints; only the explicit
     _Replace saved key_ answer continues. A plain "trust" answer to a changed
     key is treated as rejection.
3. Authentication: saved password (OS credential store) first, then prompts;
   private keys (with passphrase prompt for encrypted keys), keyboard-
   interactive (server prompts are shown verbatim, masked unless the server
   allows echo), SSH agent (OpenSSH agent / Pageant on Windows, `SSH_AUTH_SOCK`
   elsewhere). Three tries per method, then `auth_failed`.
4. PTY (`xterm-256color`), shell, optional `cd -- '<initial directory>'`.

Questions to the user (`ssh-prompt` event, answered with `ssh_answer_*`) use
single-use unguessable ids, time out after 180 s and are cancelled when the
session ends. Passwords travel only inside the answer command and are wiped
from the dialog afterwards; they are never stored in a renderer store.

## Jump hosts (`ssh -J`)

**Connect through** in the connection editor names another saved connection. The
app logs in there first and opens a `direct-tcpip` channel to the target; the
target's own SSH handshake runs inside it, so the jump host only relays encrypted
data. Host keys are checked and credentials asked for on every hop, and the
password prompt says which server is asking. SFTP, monitoring and tunnels use the
final connection, so a tunnel's destination is resolved on the target.

Up to five hops can be chained; loops are refused when saving. If the jump host
was deleted or cannot be reached the connection fails. It never falls back to a
direct connection. For `ssh -J root@bastion -L 3000:… user@inner`, save the bastion,
choose it in the profile of `inner` and add the `-L` forwards as SSH tunnels.

## Production mark

**Production server** draws a red frame around the terminal, marks the tab,
and asks before pasting text that contains a line break, because
the shell runs such text at once. This covers every way of pasting. It is a
reminder, not an access control: typed input is not checked. The PROD label in the
connection list is off by default (Settings → General → Window).

## Data path and back-pressure

russh channel → 8 ms / 64 KiB coalescing → Tauri `Channel` (base64) →
`xterm.write`. The write callback acknowledges bytes (`ssh_ack`, batched). Rust
stops reading the SSH channel while more than 512 KiB are unacknowledged, which
makes russh stop reading the socket, so a slow UI throttles the remote program
instead of growing memory. Input goes through a bounded queue and never blocks
the UI.

## Terminal UI

- Copy: `Ctrl+Shift+C` / `Ctrl+Insert` / right-click with a selection.
- Paste: `Ctrl+Shift+V` / `Shift+Insert` / right-click without a selection.
- Search: `Mod+Alt+F` (configurable action "Search in terminal").
- Links: `Ctrl`+click (`Cmd` on macOS) opens an `http(s)` address in the system
  browser; a plain click does nothing. This covers addresses in the text and links
  marked by a program (OSC 8), whose tooltip shows the real target. Rust checks the
  address again (`note_open_link`): no other scheme, no embedded credentials.
- Mouse reporting, 256 colours, true colour, UTF-8 and alternate screen are
  handled by xterm.js (vim, nano, htop, mc and tmux work).
- Reconnect button appears when a session ends or fails; the failure reason is
  one of a fixed set of phrases, never raw server text.

## Tests

`src-tauri/src/ssh/integration.rs` runs the real client against an in-process
`russh` server (`testserver.rs`): password / key / encrypted key / keyboard-
interactive, rejected auth, host-key unknown/changed/rejected, shell I/O, PTY
resize, several sessions, flood back-pressure, cancellation and cleanup. No
network beyond `127.0.0.1` is used.
