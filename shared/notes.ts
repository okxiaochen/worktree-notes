import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

/** A note is a Markdown file directly inside a notes folder. */
export const NOTE_NAME_PATTERN = /^[^./\\][^/\\]*\.md$/;

/**
 * - `worktree`: `<worktree>/.paseo/notes/`, seen only in that worktree.
 * - `project`: `<project root>/.paseo/project-notes/`, seen from every worktree of the project. A
 *   separate folder name, because the project root is itself a worktree with its own notes.
 */
export const noteScope = z.enum(["worktree", "project"]);
export type NoteScope = z.infer<typeof noteScope>;

export const DEFAULT_NOTES = {
  project: ["resources.md", "todo.md"],
  worktree: ["plan.md", "todo.md"],
} as const satisfies Record<NoteScope, readonly string[]>;

const noteName = z.string().regex(NOTE_NAME_PATTERN, "Note names are Markdown files, like plan.md");

const noteFile = z.object({
  name: z.string(),
  mtimeMs: z.number(),
});

const notesListing = z.object({
  directory: z.string(),
  exists: z.boolean(),
  files: z.array(noteFile),
});

export type NotesListing = z.infer<typeof notesListing>;

export const notesListRpc = defineRpc({
  name: "notes.list",
  input: z.object({ workspaceId: z.string().min(1), scope: noteScope }),
  output: notesListing,
});

/**
 * Sends the current listing once on subscribe, then again whenever a note is added, removed or
 * changed on disk. A note's `mtimeMs` changing is how the panel learns its text changed.
 */
export const notesWatchSubscription = defineSubscription({
  name: "notes.watch",
  input: z.object({ workspaceId: z.string().min(1), scope: noteScope }),
  event: notesListing,
});

export const notesInitRpc = defineRpc({
  name: "notes.init",
  input: z.object({ workspaceId: z.string().min(1), scope: noteScope }),
  output: z.object({ files: z.array(noteFile) }),
});

export const notesReadRpc = defineRpc({
  name: "notes.read",
  input: z.object({ workspaceId: z.string().min(1), scope: noteScope, name: noteName }),
  output: z.object({ text: z.string(), mtimeMs: z.number() }),
});

export const notesWriteRpc = defineRpc({
  name: "notes.write",
  input: z.object({
    workspaceId: z.string().min(1),
    scope: noteScope,
    name: noteName,
    text: z.string(),
    /** The mtime the editor last read. A different mtime on disk is a conflict. Omit to overwrite. */
    expectedMtimeMs: z.number().optional(),
  }),
  output: z.discriminatedUnion("status", [
    z.object({ status: z.literal("saved"), mtimeMs: z.number() }),
    z.object({ status: z.literal("conflict"), mtimeMs: z.number() }),
  ]),
});
