import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/** A note is a Markdown file directly inside `<worktree>/.paseo/notes/`. */
export const NOTE_NAME_PATTERN = /^[^./\\][^/\\]*\.md$/;

export const DEFAULT_NOTES = ["resources.md", "plan.md", "todo.md"] as const;

const noteName = z.string().regex(NOTE_NAME_PATTERN, "Note names are Markdown files, like plan.md");

const noteFile = z.object({
  name: z.string(),
  mtimeMs: z.number(),
});

export const notesListRpc = defineRpc({
  name: "notes.list",
  input: z.object({ workspaceId: z.string().min(1) }),
  output: z.object({
    directory: z.string(),
    exists: z.boolean(),
    files: z.array(noteFile),
  }),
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
