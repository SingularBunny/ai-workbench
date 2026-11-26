// Owner's rules for ACP agents: a managed block in an agent's global instructions file that points it at the
// rules and memory of the agent's MAIN model (WORKBENCH_DEFAULT_RUNTIME): with Claude CLI as the main runtime,
// ~/.claude/CLAUDE.md, a project's CLAUDE.md and ~/.claude/projects/<slug>/memory; with another main runtime,
// that runtime's own files. The same adapters as the OpenClaw fork's agents.defaults.mainMemory.
//
// ACP agents do not read another runtime's files on their own (JetBrains Junie reads only AGENTS.md,
// .junie/AGENTS.md, ~/.junie/AGENTS.md and .junie/guidelines.md), so lessons the owner gave one model never reach
// another. The installer writes nothing into the user's repositories: only the agent's own global file, and only
// between the markers below; text outside the block stays as the user wrote it. Uninstall removes the block, and
// the file too when the install created it and nothing else is left in it.
//
// Pure functions, no I/O: setup.mjs reads and writes the files.
import path from "node:path";

const FEEDBACK_FORMAT = [
  "  ```markdown",
  "  ---",
  "  name: <short-kebab-case-name, same as the file name>",
  "  description: <one line: the rule and when it applies>",
  "  metadata:",
  "    type: feedback",
  "  ---",
  "",
  "  <the rule itself>",
  "",
  "  **Why:** <what happened and the date>",
  "",
  "  **How to apply:** <when and how to follow it>",
  "  ```",
];

/**
 * Where the main model keeps rules and memory, per main runtime: `label`, `read` (what to read before work) and
 * `lessons` (where and how to save a lesson so the main model sees it). Another runtime is one more entry;
 * an unknown one falls back to OpenClaw's own workspace memory.
 */
export const MAIN_MEMORY_ADAPTERS = {
  "claude-cli": {
    label: "Claude Code",
    read: [
      "- **Rules.** Read and follow `~/.claude/CLAUDE.md` (the owner's global rules). In a project without its own",
      "  `AGENTS.md`, also read the project's `CLAUDE.md` (the project root and the folders you work in).",
      "- **Memory.** Before you start, read the project's memory index `~/.claude/projects/<slug>/memory/MEMORY.md`",
      "  and the memory files it lists that concern your task. `<slug>` is the project's absolute path with every",
      "  character other than a Latin letter or a digit replaced by `-` (`/home/me/src/my_app` → `-home-me-src-my-app`).",
      "  These are the owner's corrections from earlier work: they win over your own habits.",
    ],
    lessons: [
      "- **Lessons.** When the owner corrects you, or confirms a choice that was not obvious, save the lesson right away",
      "  as a memory file in that folder, not only in your reply. Update an existing file on the same topic instead of",
      "  adding a duplicate. Format (create the folder and `MEMORY.md` if they are missing):",
      "",
      ...FEEDBACK_FORMAT,
      "",
      "  Then add one line to `MEMORY.md`: `- [Title](<name>.md) — <one-line hook>`.",
    ],
  },
  codex: {
    label: "Codex",
    read: [
      "- **Rules and memory.** Read and follow `~/.codex/AGENTS.md` (the owner's global rules and lessons) and the",
      "  project's `AGENTS.md`. These are the owner's corrections from earlier work: they win over your own habits.",
    ],
    lessons: [
      "- **Lessons.** When the owner corrects you, or confirms a choice that was not obvious, save the lesson right away",
      "  in `~/.codex/AGENTS.md` under a `## Owner lessons` heading (add it if missing): one bullet with the rule, why",
      "  (what happened, the date) and when it applies. Update a bullet on the same topic instead of adding one.",
    ],
  },
  openclaw: {
    label: "OpenClaw",
    read: [
      "- **Rules and memory.** Read `AGENTS.md`, `USER.md` and `MEMORY.md` of the OpenClaw agent workspace this chat",
      "  belongs to (`agents.entries.<id>.workspace` in `~/.openclaw/openclaw.json`; default `~/.openclaw/workspace`)",
      "  and the notes in its `memory/` folder that concern your task. They win over your own habits.",
    ],
    lessons: [
      "- **Lessons.** When the owner corrects you, or confirms a choice that was not obvious, save the lesson right away",
      "  as a short note in that workspace's `memory/` folder (the rule, why, when it applies) and add one line for it",
      "  to its `MEMORY.md`.",
    ],
  },
};

/** The main runtime's adapter id: WORKBENCH_DEFAULT_RUNTIME when it has one, else OpenClaw's own memory. */
export function mainMemoryRuntime(env = {}) {
  const id = String(env.WORKBENCH_DEFAULT_RUNTIME ?? "").trim().toLowerCase();
  if (id === "codex-cli") return "codex";
  return id && Object.hasOwn(MAIN_MEMORY_ADAPTERS, id) ? id : "openclaw";
}

/**
 * ACP agents the installer registers (openclaw/workbench.config.mjs, acp.allowedAgents) that run on this machine,
 * with the env variable that registers each and its global instructions file under the home folder. Only agents
 * the installer registers get a block: OpenClaw runs no other ACP agent (acp.allowedAgents is an allowlist).
 * A new ACP agent in workbench.config.mjs gets an entry here or in REMOTE_ACP_AGENTS (installer/test checks it).
 */
export const AGENT_RULES_TARGETS = [
  // Junie reads AGENTS.md, .junie/AGENTS.md and the global ~/.junie/AGENTS.md (docs/integrations/junie.md).
  { id: "junie", name: "Junie", when: "WORKBENCH_JUNIE", file: [".junie", "AGENTS.md"] },
];

/**
 * ACP agents the installer registers that run on another machine: their instructions file is there, and the
 * memory paths of the block would point at that machine's home, not at the main model's memory. No block.
 */
export const REMOTE_ACP_AGENTS = {
  claude: { name: "Claude CLI on a remote VM", when: "WORKBENCH_VM_SSH" },
};

/** The main runtime's own rules files: an agent's file that is one of them (or a link to one) gets no block. */
export const MAIN_RULES_FILES = {
  "claude-cli": [[".claude", "CLAUDE.md"]],
  codex: [[".codex", "AGENTS.md"]],
  openclaw: [[".openclaw", "workspace", "AGENTS.md"]],
};

export const RULES_BEGIN = "<!-- ai-workbench:agent-rules begin (written by the ai-workbench installer; edit outside this block) -->";
export const RULES_END = "<!-- ai-workbench:agent-rules end -->";

/** The block: what the agent must read, where to save lessons, and when a task counts as done. */
export function agentRulesBlock(runtime = "openclaw") {
  const adapter = MAIN_MEMORY_ADAPTERS[runtime] ?? MAIN_MEMORY_ADAPTERS.openclaw;
  return [
    RULES_BEGIN,
    "## Owner's rules and memory",
    "",
    `The owner keeps rules and lessons in the memory of the agent's main model (${adapter.label}).`,
    "They apply to you as well, whatever model you are.",
    "",
    ...adapter.read,
    ...adapter.lessons,
    "- **Done.** Say a task is done only after you checked the real goal where the owner will see it: the running",
    "  program, the page in the browser, the live chat. Passing tests or a command that exited 0 are evidence, not",
    "  the result. If you could not check the goal, say what is left unverified.",
    RULES_END,
  ].join("\n");
}

const findBlock = (text) => {
  const start = text.indexOf(RULES_BEGIN);
  if (start < 0) return null;
  const end = text.indexOf(RULES_END, start);
  return end < 0 ? null : { start, end: end + RULES_END.length };
};

/** New file text with the block in place: replaced where it was, otherwise appended after the user's text. */
export function applyRulesBlock(text, block = agentRulesBlock()) {
  const cur = String(text ?? "");
  const at = findBlock(cur);
  if (at) return cur.slice(0, at.start) + block + cur.slice(at.end);
  const body = cur.replace(/\s+$/, "");
  return (body ? `${body}\n\n` : "") + block + "\n";
}

/** File text without the block; "" when nothing else was in the file. */
export function removeRulesBlock(text) {
  const cur = String(text ?? "");
  const at = findBlock(cur);
  if (!at) return cur;
  const before = cur.slice(0, at.start).replace(/\s+$/, "");
  const after = cur.slice(at.end).trim();
  const rest = [before, after].filter(Boolean).join("\n\n");
  return rest ? `${rest}\n` : "";
}

/**
 * Install steps, one per configured agent. read(file): the text, or null when the file does not exist;
 * isLink(file): a symbolic link (an AGENTS.md linked to ~/.claude/CLAUDE.md would put the block into CLAUDE.md,
 * so a link is left alone with a reason); realpath(file): the file with every linked folder resolved (also for
 * a file that does not exist yet), so that a file inside a linked folder is not the main runtime's own file either.
 */
export function agentRulesSteps({ env, home, read, isLink, realpath = (f) => f }) {
  const steps = [];
  const runtime = mainMemoryRuntime(env);
  const own = new Set((MAIN_RULES_FILES[runtime] ?? []).map((f) => realpath(path.join(home, ...f))));
  for (const t of AGENT_RULES_TARGETS) {
    if (!String(env[t.when] ?? "").trim()) continue;
    const file = path.join(home, ...t.file);
    const id = `${t.name} ${file}`;
    if (isLink(file)) {
      steps.push({ kind: "skip", id, reason: "a symbolic link (to your own rules file?); add the owner's rules block by hand, see docs/integrations/junie.md" });
      continue;
    }
    if (own.has(realpath(file))) {
      steps.push({ kind: "skip", id, reason: `the main runtime's own rules file (${MAIN_MEMORY_ADAPTERS[runtime].label}): it already has the owner's rules` });
      continue;
    }
    const before = read(file);
    const text = applyRulesBlock(before ?? "", agentRulesBlock(runtime));
    if (text === before) { steps.push({ kind: "agent-rules", id, file, note: "already up to date" }); continue; }
    steps.push({ kind: "agent-rules", id, file, text, created: before === null,
      note: before === null ? "create with the owner's rules block" : findBlock(before) ? "update the owner's rules block" : "add the owner's rules block; your text stays" });
  }
  return steps;
}
