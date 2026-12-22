import { lstat, mkdir, readdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import {
  DEFAULT_NOTES,
  NOTE_NAME_PATTERN,
  type NoteScope,
  type NotesListing,
  type notesInitRpc,
  type notesListRpc,
  type notesReadRpc,
  type notesWriteRpc,
} from "../shared/notes";

type DefaultNote = (typeof DEFAULT_NOTES)[NoteScope][number];

// Each note opens with one italic line saying what belongs in it, so an agent reading the file
// sees the shape even when it never saw the instructions. `isEmptyNote` treats the line as
// scaffolding, and the panel's todo view skips it.
const DEFAULT_CONTENT: Record<DefaultNote, string> = {
  "resources.md":
    "# Resources\n\n_Links and pointers only: PRD, tech spec, test reports, dashboards, tickets._\n\n| Resource | Notes |\n| --- | --- |\n|  |  |\n",
  "plan.md":
    "# Plan\n\n_The current approach and the decisions behind it. Short, and updated when the approach changes._\n\n",
  "todo.md":
    "# Todo\n\n_Tasks only: `- [ ]` lines under `## ` phases. Anything else belongs in another note._\n\n- [ ] \n",
};

// Keeps notes out of Git in any repository: a `*` pattern ignores the folder and itself.
const NOTES_GITIGNORE = "*\n";

type NoteFile = { name: string; mtimeMs: number };

export type NotesFolders = Record<NoteScope, string>;

/** The two notes folders under a worktree and its project root. */
export function notesFolders(worktreeDirectory: string, projectRoot: string): NotesFolders {
  return {
    worktree: path.join(worktreeDirectory, ".paseo", "notes"),
    project: path.join(projectRoot, ".paseo", "project-notes"),
  };
}

/** Resolves both folders from the daemon's own record of the workspace, never a client path. */
export async function workspaceNotesFolders(
  workspaceId: string,
  { paseo }: Pick<PluginHandlerContext, "paseo">,
): Promise<NotesFolders> {
  const workspace = await paseo.workspaces.ref(workspaceId).refresh();
  if (!workspace?.workspaceDirectory) throw new Error(`Workspace ${workspaceId} has no directory`);
  // A project without a recorded root (a plain directory) is its own root.
  return notesFolders(
    workspace.workspaceDirectory,
    workspace.projectRootPath || workspace.workspaceDirectory,
  );
}

export async function notesDirectory(
  workspaceId: string,
  scope: NoteScope,
  context: Pick<PluginHandlerContext, "paseo">,
): Promise<string> {
  return (await workspaceNotesFolders(workspaceId, context))[scope];
}

function notePath(directory: string, name: string): string {
  if (!NOTE_NAME_PATTERN.test(name) || path.basename(name) !== name) {
    throw new Error(`Invalid note name: ${name}`);
  }
  return path.join(directory, name);
}

/** Rejects symlinks so a note can never point outside the notes folder. */
async function assertRegularFile(file: string): Promise<void> {
  const info = await lstat(file);
  if (!info.isFile()) throw new Error(`${path.basename(file)} is not a regular file`);
}

async function listNotes(directory: string): Promise<NoteFile[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const stats = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && NOTE_NAME_PATTERN.test(entry.name))
      .map(async (entry): Promise<NoteFile | null> => {
        try {
          return { name: entry.name, mtimeMs: (await stat(path.join(directory, entry.name))).mtimeMs };
        } catch (cause) {
          // Removed or renamed between readdir and stat, as an agent's save does: skip it.
          if (isMissing(cause)) return null;
          throw cause;
        }
      }),
  );
  const notes = stats.filter((note): note is NoteFile => note !== null);
  return notes.sort((a, b) => noteOrder(a.name) - noteOrder(b.name) || a.name.localeCompare(b.name));
}

const NOTE_ORDER: readonly string[] = ["resources.md", "plan.md", "todo.md"];

/** Default notes first, in their fixed order; everything else after them by name. */
function noteOrder(name: string): number {
  const index = NOTE_ORDER.indexOf(name);
  return index === -1 ? NOTE_ORDER.length : index;
}

function isMissing(cause: unknown): boolean {
  return (cause as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

/** Writes beside the target, then renames, so a reader never sees a half-written note. */
async function writeAtomically(file: string, text: string): Promise<void> {
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temporary, text, "utf8");
  await rename(temporary, file);
}

/** The folder's notes, or `exists: false` when the folder is not there yet. */
export async function readListing(directory: string): Promise<NotesListing> {
  try {
    return { directory, exists: true, files: await listNotes(directory) };
  } catch (cause) {
    if (isMissing(cause)) return { directory, exists: false, files: [] };
    throw cause;
  }
}

export async function listNotesHandler(
  { workspaceId, scope }: RpcInput<typeof notesListRpc>,
  context: PluginHandlerContext,
): Promise<RpcOutput<typeof notesListRpc>> {
  return readListing(await notesDirectory(workspaceId, scope, context));
}

export async function initNotesHandler(
  { workspaceId, scope }: RpcInput<typeof notesInitRpc>,
  context: PluginHandlerContext,
): Promise<RpcOutput<typeof notesInitRpc>> {
  const directory = await notesDirectory(workspaceId, scope, context);
  await mkdir(directory, { recursive: true });
  // `wx` leaves an existing file alone: initialising twice never overwrites a note.
  await writeFile(path.join(directory, ".gitignore"), NOTES_GITIGNORE, { flag: "wx" }).catch(
    ignoreExisting,
  );
  for (const name of DEFAULT_NOTES[scope]) {
    await writeFile(path.join(directory, name), DEFAULT_CONTENT[name], { flag: "wx" }).catch(
      ignoreExisting,
    );
  }
  return { files: await listNotes(directory) };
}

function ignoreExisting(cause: unknown): void {
  if ((cause as NodeJS.ErrnoException | undefined)?.code !== "EEXIST") throw cause;
}

export async function readNoteHandler(
  { workspaceId, scope, name }: RpcInput<typeof notesReadRpc>,
  context: PluginHandlerContext,
): Promise<RpcOutput<typeof notesReadRpc>> {
  const file = notePath(await notesDirectory(workspaceId, scope, context), name);
  await assertRegularFile(file);
  const [text, info] = await Promise.all([readFile(file, "utf8"), stat(file)]);
  return { text, mtimeMs: info.mtimeMs };
}

export async function writeNoteHandler(
  { workspaceId, scope, name, text, expectedMtimeMs }: RpcInput<typeof notesWriteRpc>,
  context: PluginHandlerContext,
): Promise<RpcOutput<typeof notesWriteRpc>> {
  const directory = await notesDirectory(workspaceId, scope, context);
  const file = notePath(directory, name);
  await mkdir(directory, { recursive: true });
  try {
    await assertRegularFile(file);
    const current = (await stat(file)).mtimeMs;
    if (expectedMtimeMs !== undefined && current !== expectedMtimeMs) {
      return { status: "conflict", mtimeMs: current };
    }
  } catch (cause) {
    if (!isMissing(cause)) throw cause;
  }
  await writeAtomically(file, text);
  return { status: "saved", mtimeMs: (await stat(file)).mtimeMs };
}
