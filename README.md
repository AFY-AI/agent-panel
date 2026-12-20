# Agent Panel

A self-hosted web control panel for a server you work on from a browser, phone included: real terminals and CLI agents in the browser, a file editor, and a catalog of machines to connect to over ssh.

It is one Node.js process with no external database, and all configuration lives in `.env`. The idea of a canvas with terminal cards comes from [CanvasTTY](https://github.com/howdeploy/CanvasTTY) (MIT); the code here is written from scratch.

## What it does

- **Terminals.** A session is a real pty on the server: `bash`, `claude`, `codex`, any CLI. Sessions live as long as the panel process and survive a browser reconnect (up to 200 KB of output is kept per session).
- **Canvas.** Terminals as cards: drag, resize, zoom. On a phone the layout defaults to tabs, on a desktop to the canvas. The layout is remembered in the browser.
- **Machines.** A catalog of ssh targets: address, port, user and how to sign in - key, ssh-agent or password. A connection opens a plain `ssh` in a pty, so `~/.ssh/config`, `known_hosts`, keys and everything else already configured on the machine keep working. A saved password is encrypted on disk and never returned to the browser.
- **Files.** View and edit text files up to 1 MB, create, rename, move and delete. Files are grouped into categories (folders, code, text, media, archives, system), categories collapse, and the state is remembered. Service files are collapsed by default.
- **Widgets.** A clock, the audit journal, a reader for public pages. Your own widgets are folders in `plugins/` with a `manifest.json`.
- **Audit journal.** `logs/audit.jsonl`: sign-ins, session start and stop, file operations. Tokens and keys are stripped, terminal content is never written.

## Requirements

- Node.js 20 or newer
- `openssh-client` - for connections to other machines
- build tools for `node-pty`: `sudo apt install -y build-essential python3`

## Install

```bash
git clone https://github.com/AFY-AI/agent-panel agent-panel
cd agent-panel
cp .env.example .env      # then fill in your token
npm install
npm run build
npm start                 # http://127.0.0.1:8787
```

A token for `.env`:

```bash
openssl rand -hex 32
```

If no token is set, the server generates a temporary one at startup and prints it to the console.

For development: `npm run dev` - the server on 8787 and Vite on 5173 with hot reload.

## Configuration

Everything goes through environment variables (the `.env` file):

| Variable | Default | What it is |
| --- | --- | --- |
| `AGENT_PANEL_TOKEN` | - | A single access token |
| `AGENT_PANEL_TOKENS` | - | Several tokens: `label:token,label:token`. Replaces `AGENT_PANEL_TOKEN`; the journal then shows which label acted |
| `PORT`, `HOST` | `8787`, `127.0.0.1` | Where the panel listens. `127.0.0.1` means the machine only |
| `PROJECTS_ROOT` | `~/projects` | Root of the file manager and of the folders sessions start in |
| `FILES_DENY` | `.ssh,.gnupg,.aws,.kube,.docker,.cloudflared,.env,.netrc,.bash_history` | Names hidden from the file API |
| `AUDIT_LOG` | `logs/audit.jsonl` | The audit journal |
| `HOSTS_FILE` | `~/.agent-panel/hosts.json` | The machine catalog |
| `HOSTS_KEY_FILE` | `~/.agent-panel/hosts.key` | Encryption key for saved passwords (created on demand, mode 0600) |
| `AGENTS_FILE` / `AGENT_PANEL_AGENTS` | - | Your own agent list: a path to a JSON file, or a JSON string |
| `PLUGINS_DIR` | `plugins` | The widget plugins folder |
| `AGENT_PANEL_USAGE_FILE` | `~/usage/providers.json` | JSON with provider spending for the block on the home screen |
| `SESSION_IDLE_TTL_MIN` | `720` | Minutes before a session with no attached terminal is closed (0 - never) |
| `SESSION_EXITED_TTL_MIN` | `10` | Minutes before a finished session is removed |

The default agent list is the terminal, `claude`, `codex`, `gemini` and `aider`. Your own list looks like this:

```json
[
  { "id": "my-agent", "name": "My agent", "command": "my-agent", "args": ["--fast"], "description": "..." }
]
```

and is plugged in with `AGENTS_FILE=/path/agents.json` or `AGENT_PANEL_AGENTS='[{...}]'`. Entries with the same `id` replace the built-in ones, the rest are added. The terminal is always there.

## Machines and passwords

A machine profile is an address, a port, a user and a way to sign in. A connection starts a plain `ssh` in a pty; the panel does not implement its own transport and knows nothing about keys beyond a file path.

Three ways to sign in:

- **key** - path to a private key on the panel machine (for example `~/.ssh/id_ed25519`);
- **ssh-agent** - the `ssh-agent` and `~/.ssh/config` of that machine are used;
- **password** - stored in `hosts.json` encrypted (AES-256-GCM, key in `HOSTS_KEY_FILE`, mode 0600) and typed into the `ssh` prompt once at the start of a session. The API never returns it: only `hasPassword` goes out.

What this gives and what it does not: the encryption protects the profile file if it is taken away from the machine. It does not protect you from someone who already has access to the server as the panel's user. If that matters, use a key or ssh-agent - there are no passwords in them at all.

The reachability check in the interface is a TCP connect to the port; no credentials are used.

## Security

- The panel listens on `127.0.0.1`. Exposing it is a deliberate step: a reverse proxy with TLS, cloudflared, an ssh tunnel. The token is the only protection, so it must be long and random.
- The file API is limited to `PROJECTS_ROOT`, does not follow symlinks and hides the names in `FILES_DENY`. If you widen the root to a home directory, add everything that must not be visible to `FILES_DENY`.
- Panel tokens are not passed to child processes: sessions and agents do not inherit them.
- Request bodies and terminal content never reach the journal.

## Plugins

A folder in `plugins/` with a `manifest.json` becomes a widget:

```json
{ "id": "my-widget", "name": "My widget", "type": "json-file", "file": "data.json" }
```

`type: "text"` shows text from the manifest, `json-file` shows the content of a file in the plugin folder (handy when cron or a script writes the data). More in `plugins/README.md`.

## Layout

```
server/         Express + ws: API, sessions (node-pty), files, machines, plugins, journal
web/src/        React: pages (home, machines, canvas, files), components, styles
plugins/        widget plugins
tests/          smoke tests (node tests/tests/auth-smoke.mjs)
```

## Tests

```bash
npm run typecheck
npm run test:smoke
```

## License

MIT.
