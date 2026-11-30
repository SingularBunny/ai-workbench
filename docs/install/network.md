# Network and proxy

Some providers are reachable only through a proxy (for example a region block on `api.anthropic.com`).
The installer configures one forward proxy for OpenClaw and, separately, for Claude Code. Proxy URLs may
hold credentials (`http://user:password@host:port`): the installer never prints them; the plan shows
`<proxy URL>`.

## `.env` keys

| Key | Value | Effect |
|---|---|---|
| `WORKBENCH_PROXY_URL` | `http://…` or `https://…` | `openclaw config set proxy.proxyUrl …`: OpenClaw's managed proxy. Empty: an existing proxy config is left as is |
| `WORKBENCH_PROXY_HOSTS` | host suffixes, comma-separated | with the [fork](../openclaw-fork.md): these hosts and their subdomains go through the proxy, everything else connects directly (`env.vars.OPENCLAW_PROXY_ROUTES = <hosts>=proxy;*=direct`). Empty, `*` or `all`: everything through the proxy, as with `HTTPS_PROXY` |
| `WORKBENCH_PROXY_ROUTES` | `<hosts>=<proxy\|direct\|URL>;…;*=<proxy\|direct\|URL>` | the full form; wins over `WORKBENCH_PROXY_HOSTS` |
| `WORKBENCH_CLAUDE_CODE_PROXY` | URL, `direct`, or empty | Claude Code's own proxy, see below |

Without the fork, OpenClaw sends all of its traffic through `proxy.proxyUrl` (the plan warns about it).
The proxy settings are applied with the other settings; `env.vars.OPENCLAW_PROXY_ROUTES` goes into the
single `env.vars` write and takes effect without a Gateway restart, while a changed `proxy.proxyUrl`
restarts the Gateway.

### Rules

- A host suffix matches the host itself and every subdomain (`example.com` → `api.example.com`),
  case-insensitively and on any port. `*` is every other host. The most specific match wins.
- `proxy` is the proxy URL; `direct` connects without a proxy. A URL equal to `WORKBENCH_PROXY_URL` (or,
  without it, the first URL in the rules, which becomes `proxy.proxyUrl`) is written as `proxy`.
- Any other URL sends those sites through that proxy (HTTP CONNECT; a `user:password@` in it is sent as
  proxy authentication). It is passed to OpenClaw unchanged, so the routes then hold that URL: the plan
  shows it as `<proxy URL>` and prints no output of that write. This needs a fork Gateway with per-site
  proxy URLs; an older one ignores routes that name another URL and sends everything through
  `proxy.proxyUrl` (the plan warns).
- While the proxy is off (`proxy.enabled=false`), everything connects directly, these sites included.
- Loopback (`localhost`, `127.0.0.1`) follows `proxy.loopbackMode` (default: direct).

### Examples

```bash
# Everything through a local proxy (the default when only the URL is set).
WORKBENCH_PROXY_URL=http://127.0.0.1:3128

# Only some hosts through the proxy, the rest direct.
WORKBENCH_PROXY_URL=http://127.0.0.1:3128
WORKBENCH_PROXY_HOSTS=api.example.com,models.example.org

# Everything through the proxy except an internal host.
WORKBENCH_PROXY_ROUTES=*=http://127.0.0.1:3128;intranet.example.com=direct

# One site through a second proxy, everything else through the first.
WORKBENCH_PROXY_URL=http://127.0.0.1:3128
WORKBENCH_PROXY_ROUTES=api.example.com=http://user:password@10.0.0.2:8080;*=proxy
```

## The installer's own downloads

`installer/install.sh` downloads OpenClaw's `install-cli.sh` from `openclaw.ai` and, when
`WORKBENCH_OPENCLAW_PACKAGE` is an `https://` URL, the fork package. These downloads follow the same
optional keys: with `WORKBENCH_PROXY_URL` set, a host that matches `WORKBENCH_PROXY_HOSTS` (or every host,
when the list is empty, `*` or `all`) is fetched through the proxy, everything else directly. Without a
proxy URL everything goes directly. When the chosen route fails, the download is retried once over the
other one (proxy → direct, or direct → proxy when a proxy URL is set). `WORKBENCH_PROXY_ROUTES` is not read for these downloads. If
`openclaw.ai` is blocked on your network, add it to `WORKBENCH_PROXY_HOSTS`.

`install-cli.sh` then downloads Node and npm packages itself and follows `HTTPS_PROXY` from the
environment, not these keys.

## CLI agent backends

Agents on Claude CLI or another CLI backend run it as a child process with proxy environment
variables. With routes, `claude-cli` follows the rule for `api.anthropic.com` (with the defaults:
through the proxy); a backend whose API host is routed `direct` gets no proxy variables. To choose
per backend, including a second proxy that only that child uses:

```bash
openclaw config set env.vars.OPENCLAW_CLI_BACKEND_PROXY '"claude-cli=proxy;google-gemini-cli=http://10.0.0.5:8080"' --strict-json
```

Other programs started by OpenClaw get `HTTP(S)_PROXY` with a loopback-only `NO_PROXY` and send
everything through the proxy: a `NO_PROXY` list cannot say "only these hosts".

## Claude Code

Claude Code reads `HTTPS_PROXY`, `HTTP_PROXY` and `NO_PROXY` from its environment or from the `env`
block of `~/.claude/settings.json`; a value in settings overrides the same variable exported in the shell.

- `WORKBENCH_CLAUDE_CODE_PROXY=<url>` — the installer merges `HTTPS_PROXY` and `HTTP_PROXY` = the URL
  and `NO_PROXY=localhost,127.0.0.1,::1` into that `env` block; other keys stay. The uninstall manifest
  records a hash of each value (not the value).
- `WORKBENCH_CLAUDE_CODE_PROXY=direct` — removes the keys the installer wrote, if they still hold the
  value it wrote; keys you changed by hand stay. A proxy exported in your session environment still
  applies; to cancel it for Claude Code, set the variable to `""` in the settings `env` block yourself.
- Empty — the file is not touched, even with proxy routes set.
- Uninstall removes the recorded keys under the same rule.

OpenClaw runs Claude CLI agents with user settings loaded (`--setting-sources user`), so these keys
apply to them too, and they override the proxy variables OpenClaw passes (`OPENCLAW_CLI_BACKEND_PROXY`
or the route default). For Claude Code and OpenClaw's Claude CLI agents to differ, leave
`WORKBENCH_CLAUDE_CODE_PROXY` empty and set the proxy for interactive Claude Code in your shell.

## Proxy page

With the [fork](../openclaw-fork.md), the Control UI has a **Proxy** tab (plugin `aiwb-fork-settings`;
the installer turns on Custom plugin UI for it). Anyone connected can view it; saving and the check need
an admin connection.

It works like a browser proxy switcher (SwitchyOmega, FoxyProxy): a switch and the proxy in use at the
top, a list of named proxies, and rules per site and per CLI backend.

- **Proxy** — one **Turn off** / **Turn on** for everything that uses a proxy: OpenClaw, Claude Code and Claude
  chats, CLI backends, Junie, the answer judge and the installer. Nothing is deleted: the Claude Code keys get a
  leading underscore, the addresses stay, and turning on restores them. The Gateway restarts by itself to apply it
  (after running agent turns finish). **PARTLY ON** means some consumers still use a proxy. The default proxy is
  changed with **Use this proxy**.
- **Consumers** — the state of each, and a proxy for Claude Code, Junie and the judge: the default one, `direct`
  or any profile.
- **Models** — a profile for each model or provider; needs a fork Gateway with per-model proxies.
- **Proxy profiles** — named proxies with their `scheme://host:port` (never the password). **Add proxy**, **Edit**
  (rename or type a new address), **Make default**, **Remove** (only when nothing uses it).
- **Sites** — the hosts that go through a proxy or directly, and the rule for every other host. A site picks
  the default proxy, any listed proxy or `direct`; a listed proxy other than the default needs a fork Gateway
  with per-site proxy URLs (an older one offers only the default proxy or `direct`). While the proxy is off,
  every site goes directly, whatever its rule. **Save…** shows the resulting
  `OPENCLAW_PROXY_ROUTES` and writes it after **Confirm**; it takes effect without a restart.
- **CLI backends** — which proxy each CLI agent backend gets now (`claude-cli` follows the rule of
  `api.anthropic.com`), and a list to set it per backend to the Gateway proxy, `direct` or any listed proxy
  (`OPENCLAW_CLI_BACKEND_PROXY`, no restart).
- **Check** — requests each listed host and common provider hosts directly and through the proxy picked next
  to **Check** (the default one unless you pick another) and shows the HTTP status or error and the time.
  *Blocked directly, works via proxy → add to proxy list* means the host needs the proxy; **Add to sites**
  puts it into the Sites list (save to apply).

The installer writes the proxy address and the routes on every run when `WORKBENCH_PROXY_URL` or
`WORKBENCH_PROXY_ROUTES` is set in `~/.openclaw/.env`. So that a page change survives it, changing the
default proxy, its address or the site rules on the page also writes `WORKBENCH_PROXY_URL` and
`WORKBENCH_PROXY_ROUTES` in that file (only those lines). `WORKBENCH_PROXY_ROUTES` wins over
`WORKBENCH_PROXY_HOSTS`; a profile that sets `WORKBENCH_PROXY_ROUTES` in its `ENV` still wins over `.env`.
The switch is `WORKBENCH_PROXY_ENABLED=0` there: a reinstall keeps every proxy off (Claude Code keys someone switched
off by hand with an underscore stay off too, unless it is `1`). The profiles, the model choices and the CLI backend
proxy are not installer keys and stay as they are.

## Typical setup

```bash
WORKBENCH_PROXY_URL=http://127.0.0.1:3128
WORKBENCH_CLAUDE_CODE_PROXY=http://127.0.0.1:3128
```

OpenClaw sends everything through the proxy (with the fork, `WORKBENCH_PROXY_HOSTS` narrows it to the hosts
that need it); interactive Claude Code uses the proxy as well.
