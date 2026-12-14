import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

/** A note is a Markdown file directly inside `<worktree>/.paseo/notes/`. */
export const NOTE_NAME_PATTERN = /^[^./\\][^/\\]*\.md$/;

export const DEFAULT_NOTES = ["resources.md", "plan.md", "todo.md"] as const;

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
  input: z.object({ workspaceId: z.string().min(1) }),
  output: notesListing,
});

/**
 * Sends the current listing once on subscribe, then again whenever a note is added, removed or
 * changed on disk. A note's `mtimeMs` changing is how the panel learns its text changed.
 */
export const notesWatchSubscription = defineSubscription({
  name: "notes.watch",
  input: z.object({ workspaceId: z.string().min(1) }),
  event: notesListing,
});

export const notesInitRpc = defineRpc({
  name: "notes.init",
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({ files: z.array(noteFile) }),
});

export const notesReadRpc = defineRpc({
  name: "notes.read",
  input: z.object({ workspaceId: z.string().min(1), name: noteName }),
  output: z.object({ text: z.string(), mtimeMs: z.number() }),
});

export const notesWriteRpc = defineRpc({
  name: "notes.write",
  input: z.object({
    workspaceId: z.string().min(1),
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
