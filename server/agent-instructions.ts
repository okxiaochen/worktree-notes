import type { PluginHookContext, PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import { notesDirectory } from "./notes";

/**
 * `agent.open.before`: tells the agent where this worktree's notes are and how to use them.
 *
 * Skips opens that only read history, background helpers (they report to the agent that started
 * them), and providers that do not apply system instructions (ACP providers).
 */
export async function appendNotesInstructions(
  { request }: { request: PluginSessionOpenRequest },
  context: PluginHookContext,
): Promise<PluginSessionOpenRequest | undefined> {
  if (request.purpose !== "interactive") return undefined;
  if (request.background) return undefined;
  if (!request.capabilities.appendSystemPrompt) return undefined;

  const directory = await resolveDirectory(request, context);
  return {
    ...request,
    appendSystemPrompt: [...(request.appendSystemPrompt ?? []), notesInstructions(directory)],
  };
}

/** The same folder the Notes panel shows; the agent's cwd when it has no workspace. */
async function resolveDirectory(
  request: PluginSessionOpenRequest,
  context: PluginHookContext,
): Promise<string> {
  if (request.workspaceId) {
    try {
      return await notesDirectory(request.workspaceId, context);
    } catch (cause) {
      console.warn(`[worktree-notes] using the agent cwd for notes: ${String(cause)}`);
    }
  }
  return `${request.cwd.replace(/\/+$/, "")}/.paseo/notes`;
}

export function notesInstructions(directory: string): string {
  return `## Worktree notes

This worktree keeps shared notes in \`${directory}\`. They are Markdown files outside Git, and the user reads and edits them in Paseo's Notes panel, so keep them accurate.

- \`resources.md\`: links to key documents (PRD, tech spec, test reports).
- \`plan.md\`: the current technical plan and the decisions behind it.
- \`todo.md\`: the task list, as Markdown checkboxes grouped by phase.
- Any other \`.md\` file in the folder: a document the user wants to keep.

How to use them:

- Before substantial work, read the notes that exist.
- When you write a plan, design or other document the user should keep, save it in this folder (update \`plan.md\`, or add a new \`.md\` file with a short lowercase name) and give its path in your reply instead of only answering in chat.
- Keep \`todo.md\` current: tick items you finish, add items you discover.
- Edit in place. Do not delete or rewrite content you did not write unless the user asks.
- If the folder does not exist and you need it, create it and put a \`.gitignore\` containing \`*\` inside it, so the notes stay out of Git.`;
}
