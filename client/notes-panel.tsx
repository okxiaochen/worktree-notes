import type { PluginTheme } from "@getpaseo/plugin";
import {
  type PluginWorkspacePanelProps,
  useRpc,
  useSubscription,
  useTabState,
} from "@getpaseo/plugin/client";
import { Loading, Markdown, ScrollView } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { z } from "zod";
import {
  type NotesListing,
  notesInitRpc,
  notesListRpc,
  notesReadRpc,
  notesWatchSubscription,
  notesWriteRpc,
} from "../shared/notes";
import { AskBar } from "./ask-bar";
import { type NoteEditorHandle, type NoteSelection, mountEditor } from "./web";

const SAVE_DELAY_MS = 500;

const tabStateSchema = z.object({
  file: z.string().nullable(),
  view: z.enum(["preview", "edit"]),
});
const defaultTabState = { file: null, view: "preview" } as const;

const notesKey = (workspaceId: string) => ["notes", workspaceId] as const;
const noteKey = (workspaceId: string, name: string) => ["notes", workspaceId, "file", name] as const;

export function NotesPanel({ workspaceId, theme, layout, tab }: PluginWorkspacePanelProps) {
  const [state, setState] = useTabState(tab, tabStateSchema, defaultTabState);
  const listNotes = useRpc(notesListRpc);
  const initNotes = useRpc(notesInitRpc);
  const queryClient = useQueryClient();
  const styles = useStyles(theme);

  const list = useQuery({
    queryKey: notesKey(workspaceId),
    queryFn: () => listNotes({ workspaceId }),
  });
  const init = useMutation({
    mutationFn: () => initNotes({ workspaceId }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notesKey(workspaceId) }),
  });
  // The daemon pushes the listing whenever a note changes on disk, from an agent, a terminal or
  // another client. A changed mtime means that note's text is stale.
  useSubscription(notesWatchSubscription, { workspaceId }, (listing) => {
    const previous = queryClient.getQueryData<NotesListing>(notesKey(workspaceId));
    queryClient.setQueryData(notesKey(workspaceId), listing);
    const before = new Map(previous?.files.map((file) => [file.name, file.mtimeMs]));
    for (const file of listing.files) {
      if (before.has(file.name) && before.get(file.name) !== file.mtimeMs) {
        void queryClient.invalidateQueries({ queryKey: noteKey(workspaceId, file.name) });
      }
    }
  });
  const refresh = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: notesKey(workspaceId) }),
    [queryClient, workspaceId],
  );

  if (list.status === "pending") return <Loading />;
  if (list.status === "error") {
    return (
      <View style={styles.panel}>
        <Text style={styles.error}>{messageOf(list.error)}</Text>
        <TextButton label="Retry" theme={theme} onPress={refresh} />
      </View>
    );
  }

  const files = list.data.files;
  if (files.length === 0) {
    return (
      <View style={[styles.panel, styles.empty]}>
        <Text style={styles.title}>No notes in this worktree yet</Text>
        <Text style={styles.muted}>
          Notes live in .paseo/notes/ and stay out of Git. Each worktree has its own.
        </Text>
        <TextButton
          label={init.isPending ? "Creating…" : "Create resources, plan and todo"}
          theme={theme}
          primary
          onPress={() => init.mutate()}
        />
        {init.error ? <Text style={styles.error}>{messageOf(init.error)}</Text> : null}
      </View>
    );
  }

  const selected = files.some((file) => file.name === state.file) ? state.file! : files[0]!.name;
  const diskMtimeMs = files.find((file) => file.name === selected)?.mtimeMs;
  const canEdit = layout.platform === "web";
  const view = canEdit ? state.view : "preview";

  return (
    <View style={styles.panel}>
      <View style={styles.toolbar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.files}>
          {files.map((file) => (
            <Pressable
              key={file.name}
              accessibilityRole="tab"
              accessibilityState={{ selected: file.name === selected }}
              onPress={() => setState({ ...state, file: file.name })}
              style={[styles.chip, file.name === selected ? styles.chipActive : null]}
            >
              <Text style={file.name === selected ? styles.chipTextActive : styles.chipText}>
                {file.name.replace(/\.md$/, "")}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
        {canEdit ? (
          <TextButton
            label={view === "edit" ? "Preview" : "Edit"}
            theme={theme}
            onPress={() => setState({ ...state, view: view === "edit" ? "preview" : "edit" })}
          />
        ) : null}
        <TextButton label="Refresh" theme={theme} onPress={refresh} />
      </View>
      {view === "edit" ? (
        <NoteEditor
          key={selected}
          workspaceId={workspaceId}
          name={selected}
          diskMtimeMs={diskMtimeMs}
          notePath={`${list.data.directory}/${selected}`}
          theme={theme}
          tab={tab}
        />
      ) : (
        <NotePreview key={selected} workspaceId={workspaceId} name={selected} theme={theme} />
      )}
    </View>
  );
}

function NotePreview({ workspaceId, name, theme }: NoteProps) {
  const readNote = useRpc(notesReadRpc);
  const styles = useStyles(theme);
  const note = useQuery({
    queryKey: noteKey(workspaceId, name),
    queryFn: () => readNote({ workspaceId, name }),
  });
  if (note.status === "pending") return <Loading />;
  if (note.status === "error") return <Text style={styles.error}>{messageOf(note.error)}</Text>;
  return (
    <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent}>
      <Markdown>{note.data.text}</Markdown>
    </ScrollView>
  );
}

type EditorStatus = "loading" | "ready" | "conflict";

/**
 * Reads the note and saves 500 ms after the last keystroke. When the note changes on disk, a clean
 * editor reloads it; an editor with unsaved edits asks first: Reload or Overwrite.
 */
function NoteEditor({
  workspaceId,
  name,
  diskMtimeMs,
  notePath,
  theme,
  tab,
}: NoteProps &
  Pick<PluginWorkspacePanelProps, "tab"> & { diskMtimeMs: number | undefined; notePath: string }) {
  const readNote = useRpc(notesReadRpc);
  const writeNote = useRpc(notesWriteRpc);
  const queryClient = useQueryClient();
  const { setModified } = tab;
  const styles = useStyles(theme);
  const parent = useRef<View>(null);
  const editor = useRef<NoteEditorHandle | null>(null);
  const text = useRef("");
  const mtime = useRef<number | undefined>(undefined);
  const unsaved = useRef<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const saving = useRef(false);
  const [status, setStatus] = useState<EditorStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [selection, setSelection] = useState<NoteSelection | null>(null);

  const load = useCallback(async () => {
    try {
      const note = await readNote({ workspaceId, name });
      text.current = note.text;
      mtime.current = note.mtimeMs;
    } catch (cause) {
      setError(messageOf(cause));
      return;
    }
    unsaved.current = null;
    setModified(false);
    editor.current?.setText(text.current);
    setError(null);
    setStatus("ready");
  }, [name, readNote, setModified, workspaceId]);

  const save = useCallback(
    async (force: boolean) => {
      const next = unsaved.current;
      if (next === null) return;
      saving.current = true;
      try {
        const result = await writeNote({
          workspaceId,
          name,
          text: next,
          expectedMtimeMs: force ? undefined : mtime.current,
        });
        if (result.status === "conflict") {
          setStatus("conflict");
          return;
        }
        mtime.current = result.mtimeMs;
      } catch (cause) {
        setError(messageOf(cause));
        return;
      } finally {
        saving.current = false;
      }
      if (unsaved.current === next) {
        unsaved.current = null;
        setModified(false);
      }
      void queryClient.invalidateQueries({ queryKey: noteKey(workspaceId, name) });
      setError(null);
      setStatus("ready");
    },
    [name, queryClient, setModified, workspaceId, writeNote],
  );

  useLayoutEffect(() => {
    editor.current = mountEditor(parent.current, text.current, theme, (next) => {
      text.current = next;
      unsaved.current = next;
      setModified(true);
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => void save(false), SAVE_DELAY_MS);
    }, setSelection);
    return () => {
      editor.current?.destroy();
      editor.current = null;
    };
  }, [save, setModified, theme]);

  useEffect(() => {
    void load();
    return () => {
      clearTimeout(saveTimer.current);
      // Leaving the editor (another note, Preview) keeps the edit, unless the note changed on disk.
      if (unsaved.current !== null) {
        void writeNote({ workspaceId, name, text: unsaved.current, expectedMtimeMs: mtime.current })
          .then((result) => {
            if (result.status === "conflict") {
              console.warn(`${name} changed on disk; unsaved edits were not written`);
            }
            void queryClient.invalidateQueries({ queryKey: noteKey(workspaceId, name) });
          })
          .catch((cause) => console.warn(`Unsaved edits to ${name} were not written: ${messageOf(cause)}`));
      }
    };
  }, [load, name, queryClient, workspaceId, writeNote]);

  // Someone else wrote the note. Our own save is told apart by the mtime it returned.
  useEffect(() => {
    if (status === "loading" || saving.current) return;
    if (diskMtimeMs === undefined || diskMtimeMs === mtime.current) return;
    if (unsaved.current === null) void load();
    else setStatus("conflict");
  }, [diskMtimeMs, load, status]);

  return (
    <View style={styles.body}>
      {status === "conflict" ? (
        <View style={styles.banner}>
          <Text style={styles.bannerText}>This note changed on disk.</Text>
          <TextButton label="Reload" theme={theme} onPress={() => void load()} />
          <TextButton label="Overwrite" theme={theme} onPress={() => void save(true)} />
        </View>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <View ref={parent} style={styles.editor} />
      {status === "loading" && !error ? <Loading /> : null}
      {selection ? (
        <AskBar workspaceId={workspaceId} notePath={notePath} selection={selection} theme={theme} />
      ) : null}
    </View>
  );
}

type NoteProps = { workspaceId: string; name: string; theme: PluginTheme };

function TextButton({
  label,
  theme,
  primary,
  onPress,
}: {
  label: string;
  theme: PluginTheme;
  primary?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={primary ? styles.primaryButton : styles.button}
    >
      <Text style={primary ? styles.primaryButtonText : styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

function useStyles(theme: PluginTheme) {
  return useMemo(() => {
    const { colors } = theme;
    return {
      panel: { flex: 1, minHeight: 0, backgroundColor: colors.surface0 },
      empty: { padding: 16, gap: 12 },
      title: { color: colors.foreground, fontWeight: "600" as const },
      muted: { color: colors.foregroundMuted },
      error: { color: colors.statusDanger, padding: 12 },
      toolbar: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 6,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      },
      files: { flex: 1 },
      chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, marginRight: 4 },
      chipActive: { backgroundColor: colors.surface2 },
      chipText: { color: colors.foregroundMuted },
      chipTextActive: { color: colors.foreground },
      body: { flex: 1, minHeight: 0 },
      bodyContent: { padding: 12 },
      editor: { flex: 1, minHeight: 0 },
      banner: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 6,
        backgroundColor: colors.surface1,
      },
      bannerText: { flex: 1, color: colors.foreground },
      button: { paddingHorizontal: 8, paddingVertical: 4 },
      buttonText: { color: colors.accent },
      primaryButton: {
        alignSelf: "flex-start" as const,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 6,
        backgroundColor: colors.accent,
      },
      primaryButtonText: { color: colors.accentForeground },
    };
  }, [theme]);
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
