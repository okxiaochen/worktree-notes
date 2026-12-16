import type { PluginTheme } from "@getpaseo/plugin";
import { type PluginWorkspacePanelProps, useRpc } from "@getpaseo/plugin/client";
import { Loading } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import { type NoteScope, notesReadRpc, notesWriteRpc } from "../shared/notes";
import { AskBar } from "./ask-bar";
import { TextButton, messageOf, noteKey, useStyles } from "./panel-ui";
import { type NoteEditorHandle, type NoteSelection, mountEditor } from "./web";

const SAVE_DELAY_MS = 500;

type EditorStatus = "loading" | "ready" | "conflict";

/**
 * Reads the note and saves 500 ms after the last keystroke. When the note changes on disk, a clean
 * editor reloads it; an editor with unsaved edits asks first: Reload or Overwrite.
 */
export function NoteEditor({
  workspaceId,
  scope,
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
      const note = await readNote({ workspaceId, scope, name });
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
  }, [name, readNote, scope, setModified, workspaceId]);

  const save = useCallback(
    async (force: boolean) => {
      const next = unsaved.current;
      if (next === null) return;
      saving.current = true;
      try {
        const result = await writeNote({
          workspaceId,
          scope,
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
      void queryClient.invalidateQueries({ queryKey: noteKey(workspaceId, scope, name) });
      setError(null);
      setStatus("ready");
    },
    [name, queryClient, scope, setModified, workspaceId, writeNote],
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
        void writeNote({
          workspaceId,
          scope,
          name,
          text: unsaved.current,
          expectedMtimeMs: mtime.current,
        })
          .then((result) => {
            if (result.status === "conflict") {
              console.warn(`${name} changed on disk; unsaved edits were not written`);
            }
            void queryClient.invalidateQueries({ queryKey: noteKey(workspaceId, scope, name) });
          })
          .catch((cause) => console.warn(`Unsaved edits to ${name} were not written: ${messageOf(cause)}`));
      }
    };
  }, [load, name, queryClient, scope, workspaceId, writeNote]);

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

type NoteProps = { workspaceId: string; scope: NoteScope; name: string; theme: PluginTheme };
