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

The user keeps short Markdown notes outside Git and reads them in Paseo's Notes panel. They are the user's working notes, not a log of your work. There are two folders:

- Project notes, \`${project}\`: shared by every worktree of this project — whatever outlives one branch.
- Worktree notes, \`${worktree}\`: only this worktree — the work on this branch.

Three notes have a fixed shape, because the panel reads them that way and shows nothing else:

- \`resources.md\` (project): links and pointers only — the PRD, tech spec, test reports, dashboards, tickets — one line each with a few words of context.
- \`plan.md\` (worktree): the current technical approach and the decisions behind it, in prose under \`## \` headings. Not a task list, not a diary of steps.
- \`todo.md\` (both folders): tasks only — \`- [ ]\` and \`- [x]\` lines grouped under \`## \` phases. Findings, background, tables, explanations and status reports are not tasks and do not belong here. Tasks for this branch go in the worktree's; project-wide work goes in the project's.

Each of those three opens with one italic line repeating its shape; leave that line in place. Keep the shape — and when something worth keeping does not fit it, that is what another note is for: add an \`.md\` file in the folder it belongs to, named for its subject, written however it needs to be written, and give its path in your reply. Those notes are yours to shape; the three above are not.

How to use them:

- Read the notes that exist in both folders before substantial work.
- Write to them when the work changes, not every turn. Changing nothing is the normal case: then leave the files alone and do not mention them.
- \`todo.md\`: tick what you finished, and add an item only for work that is really still open — something you found but did not do, a decision the user owes, or a known problem. Never add a task you finished in the same turn, and never write what you just did.
- \`plan.md\`: update it only when the approach or a decision changes, in as few lines as that change needs.
- Edit in place. Do not delete or rewrite content you did not write unless the user asks.
- If a folder does not exist and you need it, create it and put a \`.gitignore\` containing \`*\` inside it, so the notes stay out of Git.`;
}
