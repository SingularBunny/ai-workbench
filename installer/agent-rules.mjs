// Owner's rules for ACP agents: a managed block in an agent's global instructions file that points it at the
// rules and memory Claude Code keeps (~/.claude/CLAUDE.md, a project's CLAUDE.md, ~/.claude/projects/<slug>/memory).
//
// ACP agents other than Claude Code do not read those files on their own (JetBrains Junie reads only AGENTS.md,
// .junie/AGENTS.md, ~/.junie/AGENTS.md and .junie/guidelines.md), so lessons the owner gave one model never reach
// another. The installer writes nothing into the user's repositories: only the agent's own global file, and only
// between the markers below; text outside the block stays as the user wrote it. Uninstall removes the block, and
// the file too when the install created it and nothing else is left in it.
//
// Pure functions, no I/O: setup.mjs reads and writes the files.
import path from "node:path";

/**
 * ACP agents with a global instructions file: id, the .env key that turns the agent on, the file under the home
 * folder. Another agent with such a file is one more entry here.
 */
export const AGENT_RULES_TARGETS = [
  { id: "junie", name: "Junie", when: "WORKBENCH_JUNIE", file: [".junie", "AGENTS.md"] },
];

export const RULES_BEGIN = "<!-- ai-workbench:agent-rules begin (written by the ai-workbench installer; edit outside this block) -->";
export const RULES_END = "<!-- ai-workbench:agent-rules end -->";

/** The block: what the agent must read, where to save lessons, and when a task counts as done. */
export function agentRulesBlock() {
  return [
    RULES_BEGIN,
    "## Owner's rules and memory",
    "",
    "The owner keeps rules and lessons in Claude Code's files. They apply to you as well, whatever model you are.",
    "",
    "- **Rules.** Read and follow `~/.claude/CLAUDE.md` (the owner's global rules). In a project without its own",
    "  `AGENTS.md`, also read the project's `CLAUDE.md` (the project root and the folders you work in).",
    "- **Memory.** Before you start, read the project's memory index `~/.claude/projects/<slug>/memory/MEMORY.md`",
    "  and the memory files it lists that concern your task. `<slug>` is the project's absolute path with every",
    "  character other than a Latin letter or a digit replaced by `-` (`/home/me/src/my_app` → `-home-me-src-my-app`).",
    "  These are the owner's corrections from earlier work: they win over your own habits.",
    "- **Lessons.** When the owner corrects you, or confirms a choice that was not obvious, save the lesson right away",
    "  as a memory file in that folder, not only in your reply. Update an existing file on the same topic instead of",
    "  adding a duplicate. Format (create the folder and `MEMORY.md` if they are missing):",
    "",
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
    "",
    "  Then add one line to `MEMORY.md`: `- [Title](<name>.md) — <one-line hook>`.",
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
 * so a link is left alone with a reason).
 */
export function agentRulesSteps({ env, home, read, isLink }) {
  const steps = [];
  for (const t of AGENT_RULES_TARGETS) {
    if (!String(env[t.when] ?? "").trim()) continue;
    const file = path.join(home, ...t.file);
    const id = `${t.name} ${file}`;
    if (isLink(file)) {
      steps.push({ kind: "skip", id, reason: "a symbolic link (to your own rules file?); add the owner's rules block by hand, see docs/integrations/junie.md" });
      continue;
    }
    const before = read(file);
    const text = applyRulesBlock(before ?? "");
    if (text === before) { steps.push({ kind: "agent-rules", id, file, note: "already up to date" }); continue; }
    steps.push({ kind: "agent-rules", id, file, text, created: before === null,
      note: before === null ? "create with the owner's rules block" : findBlock(before) ? "update the owner's rules block" : "add the owner's rules block; your text stays" });
  }
  return steps;
}
