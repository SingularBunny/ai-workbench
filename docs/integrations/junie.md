# JetBrains Junie

[Junie](https://junie.jetbrains.com/docs/junie-cli.html) is JetBrains' coding agent. Its CLI runs as an ACP agent
(`junie --acp=true`), and OpenClaw runs it through the `acpx` plugin. Junie's turns spend your JetBrains AI
credits (or your own provider key, if you set one in Junie); JetBrains has no API key for other tools, so this is
the way to use those credits from OpenClaw.

## Setup

1. Install Junie CLI: `npm install -g @jetbrains/junie` (its postinstall puts Junie into `~/.local/share/junie`
   and `~/.local/bin/junie`).
2. Log in: run `~/.local/bin/junie` once and sign in with your JetBrains account. Junie keeps the login itself.
3. Set `WORKBENCH_JUNIE` in `~/.openclaw/.env` to the full path of `junie` and run the installer again. It installs
   `acpx`, registers Junie as the ACP agent `junie` and gives it your rules and memory
   ([Owner's rules and memory](#owners-rules-and-memory)). With the OpenClaw fork, install `acpx` from the same fork
   too ([ACPX from the fork](../openclaw-fork.md#acpx-from-the-fork)).

## Use

- **Hand a chat to Junie.** Type `/acp spawn junie --bind here` in a chat: the chat is bound to a Junie session, and
  every following message goes to Junie until you close it (`/acp close`). Owner-only: the Control UI owner can.
  Junie starts in the project's code folder when the project sets `acpCwd` ([Projects](../features/projects.md#code-folder-for-acp-agents)),
  otherwise in the agent workspace; `--cwd <folder>` picks another one.
- **One task from an agent.** An agent can hand Junie a single task and get the result back in its own turn:
  `sessions_spawn({ runtime: "acp", agentId: "junie", task: "..." })`.

There is no separate "Junie" agent in the agent list: OpenClaw sends an agent's turns to an ACP harness only through
these two paths, so such an agent's ordinary chat would answer with the default model.

**Credit balance.** With `acpx` from the fork, the installer adds `usage: { command: "stats" }` to Junie's entry:
the Usage page (provider plans and billing) and **Plan limits** on the Models page show **Junie** with its licence and
"Balance left" in credits. The fork reads it by sending Junie's own `/stats` in a throwaway session (no model call,
no credits spent), at most every 10 minutes, and shows how old the value is. With your own provider key in Junie
there is no balance, only the licence.

Junie works with its own permissions on the Gateway machine; OpenClaw's sandbox and read-only modes do not apply
to it. The model is Junie's (its own settings or `--model`), not the OpenClaw agent's.

## Owner's rules and memory

Junie reads its instructions only from `AGENTS.md` files (a project's `AGENTS.md` or `.junie/AGENTS.md`, and the
global `~/.junie/AGENTS.md`), not from the files of the agent's main model. So that the rules and lessons you gave
the main model reach Junie too, the installer (with `WORKBENCH_JUNIE` set) keeps a block in `~/.junie/AGENTS.md`
between the markers `<!-- ai-workbench:agent-rules begin … -->` and `<!-- ai-workbench:agent-rules end -->`.
The block follows the main runtime (`WORKBENCH_DEFAULT_RUNTIME`), the same way the OpenClaw fork gives every other
model the main model's memory (`agents.defaults.mainMemory`):

| Main runtime | The block points at | Lessons go to |
| --- | --- | --- |
| `claude-cli` | `~/.claude/CLAUDE.md`, the project's `CLAUDE.md` (in a project without its own `AGENTS.md`), the memory index `~/.claude/projects/<slug>/memory/MEMORY.md` and the files it lists | a memory file there in Claude Code's format (`name`, `description`, `metadata.type`; **Why** and **How to apply**) plus a line in `MEMORY.md` |
| `codex-cli` | `~/.codex/AGENTS.md` and the project's `AGENTS.md` | a bullet under `## Owner lessons` in `~/.codex/AGENTS.md` |
| unset or another | `AGENTS.md`, `USER.md`, `MEMORY.md` and `memory/` of the OpenClaw agent workspace | a note in `memory/` plus a line in `MEMORY.md` |

`<slug>` is the project path with every character other than a Latin letter or a digit replaced by `-`, the way
Claude Code names the folder. Whatever the runtime, the block also says to call a task done only after checking
the real goal where you will see it, not by passing tests alone. Change `WORKBENCH_DEFAULT_RUNTIME` and re-run the
installer to point the block at another main model.

Nothing is written into your repositories. Your own text in `~/.junie/AGENTS.md` outside the markers stays as it
is; a re-run of the installer only updates the block, and uninstall removes it.

With `claude-cli` or `codex-cli` as the main runtime, the block also carries a copy of the main global rules
(`~/.claude/CLAUDE.md` or `~/.codex/AGENTS.md`) under the heading "generated copy of …; edit the original". Edit
the original: every run of the installer refreshes the copy. If your own text in `~/.junie/AGENTS.md` already
includes those rules, the copy is left out.

**`~/.junie/AGENTS.md` as a link to the main rules file.** If it is a symbolic link to the main runtime's own rules
file (for example `~/.junie/AGENTS.md` → `~/.claude/CLAUDE.md`), the installer replaces the link with a file of its
own: the block with the copy of those rules. The linked file itself is never written. The install manifest records
the old link, and uninstall puts it back (unless you added your own text to the file; then the file stays, without
the block). A link to any other file is left alone, and the installer says so: add the block there by hand from
`installer/agent-rules.mjs`.

The installer never writes the block into the main runtime's own rules file (`~/.claude/CLAUDE.md`,
`~/.codex/AGENTS.md` or the OpenClaw workspace `AGENTS.md`), also not when `~/.junie` is a linked folder that leads
there; that case is skipped with a reason.

The block goes to every ACP agent the installer registers on this machine; today that is Junie. Claude CLI on a
remote VM (`WORKBENCH_VM_SSH`, [Remote VM](../install/remote-vm.md)) gets no block: its rules file is on the VM, and
the memory paths would point at the VM's home, not at your main model's memory.

**Claude skills in Junie.** Junie offers to import Claude Code's skills, commands and plugins (it copies them).
Links keep one copy instead: `~/.junie/skills/<name>` → `~/.claude/skills/<name>`, `~/.junie/commands` →
`~/.claude/commands`. Claude Code's plugins (hooks, MCP servers) are made for Claude Code and are better left out.

## When JetBrains refuses the connection

JetBrains AI answers **451** to some countries and **403** to some data-centre addresses (a shared VPN or proxy
exit); Junie then fails with `403 Forbidden` although the account and its subscription are fine. Junie's model
requests go to `*.labs.jb.gg`, its login and site to `jetbrains.com` and `jetbrains.ai`.

If a proxy of your own already reaches JetBrains on all three (for example a VPN client whose server sends these
domains out through an exit JetBrains accepts), set `WORKBENCH_JUNIE_PROXY=http://host:port` in `~/.openclaw/.env`
and re-run the installer (Linux, macOS): only Junie's process is pointed at it.

Otherwise the `aiwb-proxy-pool` plugin sends only Junie through other exits:

1. Install [proxybroker2](https://github.com/bluet/proxybroker2) (Python 3.10+).
2. In `~/.openclaw/.env` set `WORKBENCH_PROXY_POOL=1` (next to `WORKBENCH_JUNIE`) and re-run the installer. It
   installs the plugin and registers Junie as `bin/junie-via-pool --junie <your junie> --acp=true`: the wrapper
   points only Junie's process at the plugin's local proxy.
3. Point the plugin at proxybroker2 in its settings (`plugins.entries.aiwb-proxy-pool.config`):
   `proxybrokerPython` (a Python with proxybroker2) and, for a source checkout, `proxybrokerDir`.

The Gateway then keeps a pool of free proxies: proxybroker2 lists candidates, and each one must open an HTTPS
tunnel to `checkUrl` (`https://api.jetbrains.ai/` by default; certificate verified) without a 451; Russian
exits are skipped (`excludeCountries`). The plugin listens on `127.0.0.1:18795` (`port`); each connection goes
through a pool proxy, and the next one is tried when a tunnel fails. A proxy that fails twice in a row leaves
the pool; the pool is refreshed every `refreshMinutes` (60) and whenever fewer than `minPool` (5) are left.
The **Proxy pool** page in the Control UI shows the pool and has a **Refresh pool** button.

For `junie --task` from a terminal or Claude Code, run `junie-via-pool` (in the plugin's `bin/`) the same way.

Free proxies see the host names Junie connects to, not the content: HTTPS goes end to end through the tunnel
and Junie verifies the certificate. Only Junie uses the pool; the Gateway and other programs do not.

The local proxy accepts any program on this computer that is pointed at it. To keep it for Junie alone, set
`requireAuth: true` in the plugin's settings (off by default): the plugin then makes a password in
`~/.openclaw/workbench/proxy-pool.secret` (readable by you only), `junie-via-pool` reads it from there, and any
other program gets **407**. The password stays on this computer; the free proxies never see it.
