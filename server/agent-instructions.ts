import type { PluginHookContext, PluginSessionOpenRequest } from "@getpaseo/plugin/server";
import { type NotesFolders, notesFolders, workspaceNotesFolders } from "./notes";

/**
 * `agent.open.before`: tells the agent where the project's and this worktree's notes are and how
 * to use them.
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

  const folders = await resolveFolders(request, context);
  return {
    ...request,
    appendSystemPrompt: [...(request.appendSystemPrompt ?? []), notesInstructions(folders)],
  };
}

/** The same folders the Notes panel shows; under the agent's cwd when it has no workspace. */
async function resolveFolders(
  request: PluginSessionOpenRequest,
  context: PluginHookContext,
): Promise<NotesFolders> {
  if (request.workspaceId) {
    try {
      return await workspaceNotesFolders(request.workspaceId, context);
    } catch (cause) {
      console.warn(`[worktree-notes] using the agent cwd for notes: ${String(cause)}`);
    }
  }
  const cwd = request.cwd.replace(/\/+$/, "");
  return notesFolders(cwd, cwd);
}

export function notesInstructions({ project, worktree }: NotesFolders): string {
  return `## Project and worktree notes

The user keeps shared Markdown notes outside Git and reads and edits them in Paseo's Notes panel, so keep them accurate. There are two folders:

- Project notes, \`${project}\`: shared by every worktree of this project. Long-lived material: \`resources.md\` (links to the PRD, tech spec, test reports and other key documents), \`todo.md\` (the project's roadmap and backlog, across branches), and documents such as architecture or decisions that outlive one branch.
- Worktree notes, \`${worktree}\`: only this worktree. Work for this branch: \`plan.md\` (the current technical plan and the decisions behind it) and \`todo.md\` (the task list, as Markdown checkboxes grouped by phase).

Any other \`.md\` file in either folder is a document the user wants to keep.

How to use them:

- Before substantial work, read the notes that exist in both folders.
- When you write a plan, design or other document the user should keep, save it in the folder it belongs to (update \`plan.md\`, or add a new \`.md\` file with a short lowercase name) and give its path in your reply instead of only answering in chat.
- Keep both \`todo.md\` files current as you go, not at the end. Tasks for this branch go in the worktree's; project-wide work goes in the project's. Before you end any turn in which you finished, started or discovered a task, tick what you finished and add what you discovered. Keep each in phases (\`## \` headings) of \`- [ ]\` items; the panel shows the first phase with open items as the current one.
- Edit in place. Do not delete or rewrite content you did not write unless the user asks.
- If a folder does not exist and you need it, create it and put a \`.gitignore\` containing \`*\` inside it, so the notes stay out of Git.`;
}
