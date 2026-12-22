import type { PluginTheme } from "@getpaseo/plugin";
import {
  type PluginWorkspacePanelProps,
  useRpc,
  useSubscription,
  useTabState,
} from "@getpaseo/plugin/client";
import { Icon, Loading, Markdown, ScrollView } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { z } from "zod";
import {
  type NoteScope,
  type NotesListing,
  noteScope,
  notesInitRpc,
  notesListRpc,
  notesReadRpc,
  notesWatchSubscription,
  notesWriteRpc,
} from "../shared/notes";
import { NoteEditor } from "./note-editor";
import {
  type Todo,
  countLinks,
  currentPhase,
  isEmptyNote,
  outline,
  parseTodo,
  plainInline,
  relativeTime,
  toggleTask,
} from "./outline";
import { IconButton, TextButton, messageOf, noteKey, notesKey, useStyles } from "./panel-ui";

const SCOPES = ["project", "worktree"] as const satisfies readonly NoteScope[];
const SCOPE_LABELS: Record<NoteScope, string> = { project: "Project", worktree: "Worktree" };
const CREATE_LABELS: Record<NoteScope, string> = {
  project: "Create resources and todo",
  worktree: "Create plan and todo",
};

const tabStateSchema = z.object({
  /**
   * Notes whose expansion the user flipped, as `scope/name`. Listing the flips, not the open
   * notes, keeps the default (`opensByDefault`) for notes added later.
   */
  toggled: z.array(z.string()).optional(),
  /** The note open in the editor; null shows the overview. */
  editing: z.object({ scope: noteScope, name: z.string() }).nullable().optional(),
});
type TabState = z.infer<typeof tabStateSchema>;
const defaultTabState: TabState = { toggled: [], editing: null };

type NoteFile = NotesListing["files"][number];
type NoteText = { text: string; mtimeMs: number };
type OpenEditor = (scope: NoteScope, name: string) => void;

export function NotesPanel({ workspaceId, theme, layout, tab }: PluginWorkspacePanelProps) {
  const [state, setState] = useTabState(tab, tabStateSchema, defaultTabState);
  const project = useNotesListing(workspaceId, "project");
  const worktree = useNotesListing(workspaceId, "worktree");
  const listings = { project, worktree };
  const canEdit = layout.platform === "web";
  const editing = canEdit ? (state.editing ?? null) : null;
  const editingFile = editing
    ? listings[editing.scope].list.data?.files.find((file) => file.name === editing.name)
    : undefined;
  const toggled = new Set(state.toggled ?? []);

  if (editing && editingFile) {
    const listing = listings[editing.scope];
    return (
      <EditView
        workspaceId={workspaceId}
        scope={editing.scope}
        file={editingFile}
        directory={listing.list.data!.directory}
        theme={theme}
        tab={tab}
        onBack={() => setState({ ...state, editing: null })}
      />
    );
  }

  return (
    <Overview
      workspaceId={workspaceId}
      theme={theme}
      listings={listings}
      toggled={toggled}
      onToggle={(key) => {
        const next = new Set(toggled);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        setState({ ...state, toggled: [...next] });
      }}
      onEdit={canEdit ? (scope, name) => setState({ ...state, editing: { scope, name } }) : null}
    />
  );
}

/**
 * One scope's listing, kept current by the daemon: it pushes the listing whenever a note changes
 * on disk, from an agent, a terminal or another client. A changed mtime means that note's text is
 * stale.
 */
function useNotesListing(workspaceId: string, scope: NoteScope) {
  const listNotes = useRpc(notesListRpc);
  const initNotes = useRpc(notesInitRpc);
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: notesKey(workspaceId, scope),
    queryFn: () => listNotes({ workspaceId, scope }),
  });
  const init = useMutation({
    mutationFn: () => initNotes({ workspaceId, scope }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notesKey(workspaceId, scope) }),
  });
  useSubscription(notesWatchSubscription, { workspaceId, scope }, (listing) => {
    const previous = queryClient.getQueryData<NotesListing>(notesKey(workspaceId, scope));
    queryClient.setQueryData(notesKey(workspaceId, scope), listing);
    const before = new Map(previous?.files.map((file) => [file.name, file.mtimeMs]));
    for (const file of listing.files) {
      if (before.has(file.name) && before.get(file.name) !== file.mtimeMs) {
        void queryClient.invalidateQueries({ queryKey: noteKey(workspaceId, scope, file.name) });
      }
    }
  });
  // The listing key is a prefix of every note key in this scope, so this rereads the texts too.
  const refresh = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: notesKey(workspaceId, scope) }),
    [queryClient, scope, workspaceId],
  );
  return { list, init, refresh };
}
type Listing = ReturnType<typeof useNotesListing>;

function useNoteText(workspaceId: string, scope: NoteScope, name: string) {
  const readNote = useRpc(notesReadRpc);
  return useQuery({
    queryKey: noteKey(workspaceId, scope, name),
    queryFn: () => readNote({ workspaceId, scope, name }),
  });
}

// ---------------------------------------------------------------------------------------------
// Overview: every note on one page, each expanding in place

function Overview({
  workspaceId,
  theme,
  listings,
  toggled,
  onToggle,
  onEdit,
}: {
  workspaceId: string;
  theme: PluginTheme;
  listings: Record<NoteScope, Listing>;
  toggled: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onEdit: OpenEditor | null;
}) {
  const styles = useStyles(theme);
  const refreshAll = () => {
    listings.project.refresh();
    listings.worktree.refresh();
  };
  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { paddingLeft: 4 }]}>Notes</Text>
        <IconButton icon="RefreshCw" label="Refresh" theme={theme} onPress={refreshAll} />
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {SCOPES.map((scope) => (
          <NoteGroup
            key={scope}
            workspaceId={workspaceId}
            scope={scope}
            listing={listings[scope]}
            theme={theme}
            toggled={toggled}
            onToggle={onToggle}
            onEdit={onEdit}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function NoteGroup({
  workspaceId,
  scope,
  listing,
  theme,
  toggled,
  onToggle,
  onEdit,
}: {
  workspaceId: string;
  scope: NoteScope;
  listing: Listing;
  theme: PluginTheme;
  toggled: ReadonlySet<string>;
  onToggle: (key: string) => void;
  onEdit: OpenEditor | null;
}) {
  const styles = useStyles(theme);
  const { list, init } = listing;
  return (
    <View style={styles.group}>
      <Text style={styles.groupLabel}>{SCOPE_LABELS[scope]}</Text>
      {list.status === "pending" ? <Loading /> : null}
      {list.status === "error" ? <Text style={styles.error}>{messageOf(list.error)}</Text> : null}
      {list.status === "success" ? (
        <View style={styles.card}>
          {list.data.files.map((file, index) => (
            <NoteItem
              key={file.name}
              workspaceId={workspaceId}
              scope={scope}
              file={file}
              first={index === 0}
              theme={theme}
              toggled={toggled.has(`${scope}/${file.name}`)}
              onToggle={() => onToggle(`${scope}/${file.name}`)}
              onEdit={onEdit}
            />
          ))}
          {list.data.files.length === 0 ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={CREATE_LABELS[scope]}
              onPress={() => init.mutate()}
              style={({ pressed }) => [styles.row, pressed ? styles.rowPressed : null]}
            >
              <Icon name="Plus" size={16} color={theme.colors.foregroundMuted} />
              <Text style={styles.addRowText}>
                {init.isPending ? "Creating…" : CREATE_LABELS[scope]}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      {init.error ? <Text style={styles.error}>{messageOf(init.error)}</Text> : null}
    </View>
  );
}

/** A note's row; pressing it shows or hides the note's content right below. */
function NoteItem({
  workspaceId,
  scope,
  file,
  first,
  theme,
  toggled,
  onToggle,
  onEdit,
}: {
  workspaceId: string;
  scope: NoteScope;
  file: NoteFile;
  first: boolean;
  theme: PluginTheme;
  toggled: boolean;
  onToggle: () => void;
  onEdit: OpenEditor | null;
}) {
  const styles = useStyles(theme);
  const note = useNoteText(workspaceId, scope, file.name);
  const text = note.data?.text;
  const empty = text === undefined ? false : isEmptyNote(text);
  const summary = text === undefined ? null : summarize(file.name, text, empty);
  const expanded = text !== undefined && opensByDefault(text, empty, summary?.todo ?? null) !== toggled;
  const title = summary?.title ?? fileLabel(file.name);
  const meta = [summary?.detail, `edited ${relativeTime(file.mtimeMs)}`].filter(Boolean).join(" · ");
  return (
    <View style={first ? null : styles.rowDivider}>
      <View style={styles.itemHeader}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`${expanded ? "Collapse" : "Expand"} ${file.name}`}
          onPress={onToggle}
          style={({ pressed }) => [styles.itemToggle, pressed ? styles.rowPressed : null]}
        >
          <Icon
            name={expanded ? "ChevronDown" : "ChevronRight"}
            size={16}
            color={theme.colors.foregroundMuted}
          />
          <View style={styles.rowText}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {title}
            </Text>
            <Text style={styles.rowMeta} numberOfLines={1}>
              {meta}
            </Text>
          </View>
        </Pressable>
        {onEdit ? (
          <IconButton
            icon="Pencil"
            label={`Edit ${file.name}`}
            theme={theme}
            onPress={() => onEdit(scope, file.name)}
          />
        ) : null}
      </View>
      {note.status === "error" ? <Text style={styles.error}>{messageOf(note.error)}</Text> : null}
      {expanded && note.data ? (
        <View style={styles.itemBody}>
          {summary?.todo ? (
            <TodoBody
              workspaceId={workspaceId}
              scope={scope}
              name={file.name}
              note={note.data}
              todo={summary.todo}
              theme={theme}
            />
          ) : (
            <OutlineBody text={note.data.text} theme={theme} />
          )}
        </View>
      ) : null}
    </View>
  );
}

/** Lines a note without `## ` sections may have and still start expanded. */
const SHORT_NOTE_LINES = 8;

/**
 * Open by default when that stays compact: a todo list (only its current phase unfolds), a note
 * with sections (only their headings show), or a short note. Long single-block notes, like a big
 * table, start closed.
 */
function opensByDefault(text: string, empty: boolean, todo: Todo | null): boolean {
  if (empty) return false;
  if (todo) return true;
  const { intro, sections } = outline(text);
  if (sections.length > 0) return intro.split("\n").length <= SHORT_NOTE_LINES;
  return intro.split("\n").length <= SHORT_NOTE_LINES;
}

/** A row's title and one-line description, read from the note itself. */
function summarize(
  name: string,
  text: string,
  empty: boolean,
): { title: string; detail: string; todo: Todo | null } {
  const { title, sections } = outline(text);
  const label = plainInline(title ?? "") || fileLabel(name);
  if (empty) return { title: label, detail: "Empty", todo: null };
  // Only todo.md gets the task view, which shows nothing but tasks. Any other note may mix a few
  // checkboxes into its prose and must show all of it.
  const todo = name === "todo.md" ? parseTodo(text) : null;
  if (todo && todo.total > 0) {
    const now = currentPhase(todo);
    const open = todo.total - todo.done;
    return {
      title: label,
      detail: now ? `${open} open · phase ${now.index + 1} of ${todo.phases.length}` : "All done",
      todo,
    };
  }
  const links = countLinks(text);
  if (links > 0 && links >= sections.length) {
    return { title: label, detail: `${links} ${links === 1 ? "link" : "links"}`, todo: null };
  }
  return {
    title: label,
    detail: sections.length > 0 ? `${sections.length} sections` : "",
    todo: null,
  };
}

function fileLabel(name: string): string {
  const base = name.replace(/\.md$/, "");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

/**
 * Progress, then each phase folded with its count. The current phase starts open, and its tasks
 * tick off in place.
 */
function TodoBody({
  workspaceId,
  scope,
  name,
  note,
  todo,
  theme,
}: {
  workspaceId: string;
  scope: NoteScope;
  name: string;
  note: NoteText;
  todo: Todo;
  theme: PluginTheme;
}) {
  const styles = useStyles(theme);
  const now = currentPhase(todo);
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set(now ? [now.index] : []));
  const [showDone, setShowDone] = useState<ReadonlySet<number>>(() => new Set());
  const { toggle, error } = useToggleTask(workspaceId, scope, name);
  const renderTask = (item: Todo["phases"][number]["items"][number]) => (
    <Pressable
      key={item.line}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: item.done }}
      accessibilityLabel={plainInline(item.text)}
      onPress={() => void toggle(note, item.line, !item.done)}
      style={styles.task}
    >
      <Icon
        name={item.done ? "SquareCheck" : "Square"}
        size={16}
        color={item.done ? theme.colors.statusSuccess : theme.colors.foregroundMuted}
      />
      <Text style={[styles.taskText, item.done ? styles.taskDone : null]}>
        {plainInline(item.text)}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.foldList}>
      <View style={styles.progressRow}>
        <View style={[styles.track, { flex: 1 }]}>
          <View style={[styles.fill, { width: `${Math.round((todo.done / todo.total) * 100)}%` }]} />
        </View>
        <Text style={styles.rowMeta}>
          {todo.done} / {todo.total}
        </Text>
      </View>
      {/* Content that is not a task would otherwise be invisible here; say it is there. */}
      {todo.stray > 0 ? (
        <Text style={styles.rowMeta}>
          {todo.stray} {todo.stray === 1 ? "line" : "lines"} that aren't tasks — edit to see them
        </Text>
      ) : null}
      {todo.phases.map((phase, index) => {
        const expanded = open.has(index);
        const done = phase.items.filter((item) => item.done).length;
        return (
          <View key={`${index}:${phase.title}`}>
            <FoldHeader
              title={plainInline(phase.title) || "Tasks"}
              expanded={expanded}
              theme={theme}
              trailing={
                done === phase.items.length ? (
                  <Icon name="Check" size={16} color={theme.colors.statusSuccess} />
                ) : (
                  <Text style={styles.rowMeta}>
                    {done} / {phase.items.length}
                  </Text>
                )
              }
              onPress={() => setOpen(flip(open, index))}
            />
            {expanded ? (
              <View style={styles.foldBody}>
                {/* Open tasks first; finished ones stay behind a count until asked for. */}
                {phase.items.filter((item) => !item.done).map(renderTask)}
                {done > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showDone.has(index) }}
                    onPress={() => setShowDone(flip(showDone, index))}
                    style={styles.task}
                  >
                    <Text style={styles.rowMeta}>
                      {showDone.has(index) ? `Hide ${done} done` : `${done} done`}
                    </Text>
                  </Pressable>
                ) : null}
                {showDone.has(index) ? phase.items.filter((item) => item.done).map(renderTask) : null}
              </View>
            ) : null}
          </View>
        );
      })}
      {error ? <Text style={styles.rowMeta}>{error}</Text> : null}
    </View>
  );
}

/** The text before the first `## ` heading, then each section folded under its heading. */
function OutlineBody({ text, theme }: { text: string; theme: PluginTheme }) {
  const styles = useStyles(theme);
  const { intro, sections } = outline(text);
  const [open, setOpen] = useState<ReadonlySet<number>>(() => new Set());
  return (
    <View style={styles.foldList}>
      {intro ? <Markdown>{intro}</Markdown> : null}
      {sections.map((section, index) => {
        const expanded = open.has(index);
        return (
          <View key={`${index}:${section.title}`}>
            <FoldHeader
              title={plainInline(section.title)}
              expanded={expanded}
              theme={theme}
              onPress={() => setOpen(flip(open, index))}
            />
            {expanded ? (
              <View style={styles.foldBody}>
                <Markdown>{section.body || " "}</Markdown>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function FoldHeader({
  title,
  expanded,
  theme,
  trailing,
  onPress,
}: {
  title: string;
  expanded: boolean;
  theme: PluginTheme;
  trailing?: ReactNode;
  onPress: () => void;
}) {
  const styles = useStyles(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={title}
      onPress={onPress}
      style={({ pressed }) => [styles.foldHeader, pressed ? styles.rowPressed : null]}
    >
      <Icon
        name={expanded ? "ChevronDown" : "ChevronRight"}
        size={14}
        color={theme.colors.foregroundMuted}
      />
      <Text style={styles.foldTitle} numberOfLines={2}>
        {title}
      </Text>
      {trailing}
    </Pressable>
  );
}

function flip(set: ReadonlySet<number>, index: number): ReadonlySet<number> {
  const next = new Set(set);
  if (next.has(index)) next.delete(index);
  else next.add(index);
  return next;
}

/** Ticks a task, refusing when the note changed on disk since it was read. */
function useToggleTask(workspaceId: string, scope: NoteScope, name: string) {
  const writeNote = useRpc(notesWriteRpc);
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const toggle = useCallback(
    async (note: NoteText, line: number, done: boolean) => {
      const key = noteKey(workspaceId, scope, name);
      const next = toggleTask(note.text, line, done);
      if (next === null) {
        void queryClient.invalidateQueries({ queryKey: key });
        return;
      }
      // Show the tick at once; the write confirms it or the reread puts it back.
      queryClient.setQueryData(key, { text: next, mtimeMs: note.mtimeMs });
      try {
        const result = await writeNote({
          workspaceId,
          scope,
          name,
          text: next,
          expectedMtimeMs: note.mtimeMs,
        });
        if (result.status === "saved") {
          queryClient.setQueryData(key, { text: next, mtimeMs: result.mtimeMs });
          setError(null);
        } else {
          setError("The list changed on disk. Try again.");
        }
      } catch (cause) {
        setError(messageOf(cause));
      }
      void queryClient.invalidateQueries({ queryKey: key });
    },
    [name, queryClient, scope, workspaceId, writeNote],
  );
  return { toggle, error };
}

// ---------------------------------------------------------------------------------------------
// Editing one note

function EditView({
  workspaceId,
  scope,
  file,
  directory,
  theme,
  tab,
  onBack,
}: {
  workspaceId: string;
  scope: NoteScope;
  file: NoteFile;
  directory: string;
  theme: PluginTheme;
  tab: PluginWorkspacePanelProps["tab"];
  onBack: () => void;
}) {
  const styles = useStyles(theme);
  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <IconButton icon="ArrowLeft" label="Back to notes" theme={theme} onPress={onBack} />
        <Text style={styles.headerNoteTitle} numberOfLines={1}>
          {SCOPE_LABELS[scope]} · {file.name}
        </Text>
        <TextButton label="Done" theme={theme} onPress={onBack} />
      </View>
      <NoteEditor
        key={`${scope}/${file.name}`}
        workspaceId={workspaceId}
        scope={scope}
        name={file.name}
        diskMtimeMs={file.mtimeMs}
        notePath={`${directory}/${file.name}`}
        theme={theme}
        tab={tab}
      />
    </View>
  );
}
