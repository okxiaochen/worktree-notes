import { stat } from "node:fs/promises";
import path from "node:path";
import type { PluginHookAgent, PluginHookContext } from "@getpaseo/plugin/server";
import { workspaceNotesFolders } from "./notes";

/** Marks our own follow-up, so the turn it starts never sends another. */
export const NUDGE_MARKER = "[Worktree Notes]";

/** Tool kinds that mean the agent worked rather than only answered. */
const WORK_TOOLS = new Set(["edit", "write", "shell"]);

type TurnStart = { agent: PluginHookAgent; turnId: string | null };
type TurnEnd = TurnStart & { outcome: { kind: string } };

/**
 * Asks an agent to update `todo.md` after a turn in which it changed files or ran commands but
 * left both `todo.md` files (worktree and project) untouched.
 *
 * - Compares `todo.md`'s mtime at turn start and end, so edits by any tool, shell included, count.
 * - Skips worktrees without a `todo.md`, background and child agents, failed or canceled turns,
 *   turns that only read or answered, and the turn our own follow-up started.
 */
export class TodoNudge {
  private readonly startMtimes = new Map<string, string | null>();

  constructor(private readonly enabled: () => Promise<boolean>) {}

  readonly turnBefore = async ({ agent }: TurnStart, context: PluginHookContext): Promise<void> => {
    if (!this.applies(agent)) return;
    const todos = await todoPaths(agent, context);
    this.startMtimes.set(agent.id, todos ? await stampOf(todos) : null);
  };

  readonly turnAfter = async (
    { agent, turnId, outcome }: TurnEnd,
    context: PluginHookContext,
  ): Promise<void> => {
    const before = this.startMtimes.get(agent.id);
    this.startMtimes.delete(agent.id);
    if (!this.applies(agent) || outcome.kind !== "completed" || !turnId) return;
    if (before === undefined || before === null) return;
    const todos = await todoPaths(agent, context);
    if (!todos) return;
    const after = await stampOf(todos);
    if (after === null || after !== before) return;
    if (!(await this.enabled())) return;

    const handle = context.paseo.agents.ref(agent.id);
    const page = await handle.timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
    const items = page.entries.filter((entry) => entry.turnId === turnId).map((entry) => entry.item);
    if (items.length === 0) return;
    const prompt = items.find((item) => item.type === "user_message");
    if (prompt && "text" in prompt && String(prompt.text).startsWith(NUDGE_MARKER)) return;
    const worked = items.some(
      (item) =>
        item.type === "tool_call" &&
        item.status === "completed" &&
        WORK_TOOLS.has(item.detail.type),
    );
    if (!worked) return;
    await handle.send(nudgeText(todos));
  };

  private applies(agent: PluginHookAgent): boolean {
    return Boolean(agent.workspaceId) && !agent.background && !agent.parentAgentId;
  }
}

export function nudgeText(todos: readonly string[]): string {
  const [first, second] = todos.map((todo) => `\`${todo}\``);
  const unchanged = second ? `neither ${first} nor ${second} changed` : `${first} did not change`;
  return `${NUDGE_MARKER} You changed files in that turn, but ${unchanged}. Update the todo list for what you just did: tick finished items, add items you discovered. If nothing on the list changed, reply only "no change".`;
}

/** The worktree's and the project's `todo.md`; null when the agent has no workspace. */
async function todoPaths(
  agent: PluginHookAgent,
  context: PluginHookContext,
): Promise<string[] | null> {
  if (!agent.workspaceId) return null;
  try {
    const folders = await workspaceNotesFolders(agent.workspaceId, context);
    return [...new Set([folders.worktree, folders.project])].map((folder) =>
      path.join(folder, "todo.md"),
    );
  } catch {
    return null;
  }
}

/**
 * The todo files' mtimes as one comparable string; null when none exists, so worktrees without a
 * todo list are never nudged.
 */
async function stampOf(files: readonly string[]): Promise<string | null> {
  const mtimes = await Promise.all(
    files.map((file) =>
      stat(file).then(
        (info) => info.mtimeMs,
        () => null,
      ),
    ),
  );
  return mtimes.some((mtime) => mtime !== null) ? JSON.stringify(mtimes) : null;
}
