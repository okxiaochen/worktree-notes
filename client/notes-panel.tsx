import type { PluginTheme } from "@getpaseo/plugin";
import {
  type PluginWorkspacePanelProps,
  useRpc,
  useSubscription,
  useTabState,
} from "@getpaseo/plugin/client";
import { Icon, Loading, Markdown, ScrollView } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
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
  countLinks,
  currentPhase,
  outline,
  parseTodo,
  plainInline,
  relativeTime,
  toggleTask,
} from "./outline";
import { IconButton, messageOf, noteKey, notesKey, useStyles } from "./panel-ui";

const SCOPES = ["project", "worktree"] as const satisfies readonly NoteScope[];
const SCOPE_LABELS: Record<NoteScope, string> = { project: "Project", worktree: "Worktree" };
const CREATE_LABELS: Record<NoteScope, string> = {
  project: "Create resources and todo",
  worktree: "Create plan and todo",
};
/** How many open tasks of the current phase the overview lists. */
const NOW_TASKS = 3;

const tabStateSchema = z.object({
  /** The open note; null shows the overview. */
  note: z.object({ scope: noteScope, name: z.string() }).nullable().optional(),
  view: z.enum(["preview", "edit"]).optional(),
});
type TabState = z.infer<typeof tabStateSchema>;
const defaultTabState: TabState = { note: null, view: "preview" };

type NoteFile = NotesListing["files"][number];

export function NotesPanel({ workspaceId, theme, layout, tab }: PluginWorkspacePanelProps) {
  const [state, setState] = useTabState(tab, tabStateSchema, defaultTabState);
  const project = useNotesListing(workspaceId, "project");
  const worktree = useNotesListing(workspaceId, "worktree");
  const listings = { project, worktree };
  const canEdit = layout.platform === "web";
  const opened = state.note ?? null;
  const open = opened
    ? listings[opened.scope].list.data?.files.find((file) => file.name === opened.name)
    : undefined;

  if (opened && open) {
    const listing = listings[opened.scope];
    return (
      <NoteView
        workspaceId={workspaceId}
        scope={opened.scope}
        file={open}
        directory={listing.list.data!.directory}
        theme={theme}
        tab={tab}
        view={canEdit ? (state.view ?? "preview") : "preview"}
        canEdit={canEdit}
        onView={(view) => setState({ ...state, view })}
        onBack={() => setState({ ...state, note: null })}
        onRefresh={listing.refresh}
      />
    );
  }

  return (
    <Overview
      workspaceId={workspaceId}
      theme={theme}
      listings={listings}
      onOpen={(scope, name) => setState({ note: { scope, name }, view: "preview" })}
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

function useNoteText(workspaceId: string, scope: NoteScope, name: string, enabled = true) {
  const readNote = useRpc(notesReadRpc);
  return useQuery({
    queryKey: noteKey(workspaceId, scope, name),
    queryFn: () => readNote({ workspaceId, scope, name }),
    enabled,
  });
}

// ---------------------------------------------------------------------------------------------
// Overview

function Overview({
  workspaceId,
  theme,
  listings,
  onOpen,
}: {
  workspaceId: string;
  theme: PluginTheme;
  listings: Record<NoteScope, Listing>;
  onOpen: (scope: NoteScope, name: string) => void;
}) {
  const styles = useStyles(theme);
  const refreshAll = () => {
    listings.project.refresh();
    listings.worktree.refresh();
  };
  const hasTodo = (scope: NoteScope) =>
    listings[scope].list.data?.files.some((file) => file.name === "todo.md") ?? false;
  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={[styles.headerTitle, { paddingLeft: 4 }]}>Notes</Text>
        <IconButton icon="RefreshCw" label="Refresh" theme={theme} onPress={refreshAll} />
      </View>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        <NowCard
          workspaceId={workspaceId}
          theme={theme}
          worktreeTodo={hasTodo("worktree")}
          projectTodo={hasTodo("project")}
          onOpen={onOpen}
        />
        {SCOPES.map((scope) => (
          <NoteGroup
            key={scope}
            workspaceId={workspaceId}
            scope={scope}
            listing={listings[scope]}
            theme={theme}
            onOpen={onOpen}
          />
        ))}
      </ScrollView>
    </View>
  );
}

/**
 * The current phase of the worktree's todo list, or the project's when the worktree has nothing
 * open: progress, and the next few open tasks, which tick off in place.
 */
function NowCard({
  workspaceId,
  theme,
  worktreeTodo,
  projectTodo,
  onOpen,
}: {
  workspaceId: string;
  theme: PluginTheme;
  worktreeTodo: boolean;
  projectTodo: boolean;
  onOpen: (scope: NoteScope, name: string) => void;
}) {
  const styles = useStyles(theme);
  const worktree = useNoteText(workspaceId, "worktree", "todo.md", worktreeTodo);
  const project = useNoteText(workspaceId, "project", "todo.md", projectTodo);
  const { toggle, error } = useToggleTask(workspaceId);
  const candidates = [
    { scope: "worktree" as const, note: worktreeTodo ? worktree.data : undefined },
    { scope: "project" as const, note: projectTodo ? project.data : undefined },
  ].flatMap(({ scope, note }) => {
    if (!note) return [];
    const todo = parseTodo(note.text);
    return todo.total > 0 ? [{ scope, note, todo, now: currentPhase(todo) }] : [];
  });
  const pick = candidates.find((candidate) => candidate.now) ?? candidates[0];
  if (!pick) return null;

  const { scope, note, todo, now } = pick;
  const tasks = now?.phase.items.filter((item) => !item.done).slice(0, NOW_TASKS) ?? [];
  const phaseTitle = now ? plainInline(now.phase.title) || "Todo" : "All done";
  const meta = [
    `${SCOPE_LABELS[scope]} todo`,
    now ? `phase ${now.index + 1} of ${todo.phases.length}` : null,
    `${todo.done} of ${todo.total} done`,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <View style={styles.card}>
      <View style={styles.now}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Open the ${SCOPE_LABELS[scope].toLowerCase()} todo`}
          onPress={() => onOpen(scope, "todo.md")}
          style={styles.nowHeader}
        >
          <View style={styles.rowText}>
            <Text style={styles.nowTitle} numberOfLines={2}>
              {phaseTitle}
            </Text>
            <Text style={styles.rowMeta} numberOfLines={1}>
              {meta}
            </Text>
          </View>
          <Icon name="ChevronRight" size={16} color={theme.colors.foregroundMuted} />
        </Pressable>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${Math.round((todo.done / todo.total) * 100)}%` }]} />
        </View>
        {tasks.map((task) => (
          <Pressable
            key={task.line}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: false }}
            accessibilityLabel={plainInline(task.text)}
            onPress={() => void toggle(scope, note, task.line, true)}
            style={styles.task}
          >
            <Icon name="Square" size={16} color={theme.colors.foregroundMuted} />
            <Text style={styles.taskText}>{plainInline(task.text)}</Text>
          </Pressable>
        ))}
        {error ? <Text style={styles.rowMeta}>{error}</Text> : null}
      </View>
    </View>
  );
}

/** Ticks a task in a todo note, refusing when the note changed on disk since it was read. */
function useToggleTask(workspaceId: string) {
  const writeNote = useRpc(notesWriteRpc);
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const toggle = useCallback(
    async (
      scope: NoteScope,
      note: { text: string; mtimeMs: number },
      line: number,
      done: boolean,
    ) => {
      const key = noteKey(workspaceId, scope, "todo.md");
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
          name: "todo.md",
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
    [queryClient, workspaceId, writeNote],
  );
  return { toggle, error };
}

function NoteGroup({
  workspaceId,
  scope,
  listing,
  theme,
  onOpen,
}: {
  workspaceId: string;
  scope: NoteScope;
  listing: Listing;
  theme: PluginTheme;
  onOpen: (scope: NoteScope, name: string) => void;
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
            <NoteRow
              key={file.name}
              workspaceId={workspaceId}
              scope={scope}
              file={file}
              first={index === 0}
              theme={theme}
              onOpen={onOpen}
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

function NoteRow({
  workspaceId,
  scope,
  file,
  first,
  theme,
  onOpen,
}: {
  workspaceId: string;
  scope: NoteScope;
  file: NoteFile;
  first: boolean;
  theme: PluginTheme;
  onOpen: (scope: NoteScope, name: string) => void;
}) {
  const styles = useStyles(theme);
  const note = useNoteText(workspaceId, scope, file.name);
  const summary = note.data ? summarize(file.name, note.data.text) : null;
  const title = summary?.title ?? fileLabel(file.name);
  const meta = [summary?.detail, `edited ${relativeTime(file.mtimeMs)}`].filter(Boolean).join(" · ");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${file.name}`}
      onPress={() => onOpen(scope, file.name)}
      style={({ pressed }) => [
        styles.row,
        first ? null : styles.rowDivider,
        pressed ? styles.rowPressed : null,
      ]}
    >
      <Icon name={summary?.icon ?? "FileText"} size={16} color={theme.colors.foregroundMuted} />
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {meta}
        </Text>
      </View>
      <Icon name="ChevronRight" size={16} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}

/** A row's title, icon and one-line description, read from the note itself. */
function summarize(name: string, text: string): { title: string; icon: string; detail: string } {
  const { title, sections } = outline(text);
  const todo = parseTodo(text);
  const label = plainInline(title ?? "") || fileLabel(name);
  if (todo.total > 0) {
    const now = currentPhase(todo);
    const open = todo.total - todo.done;
    return {
      title: label,
      icon: "ListChecks",
      detail: now ? `${open} open · phase ${now.index + 1} of ${todo.phases.length}` : "All done",
    };
  }
  const links = countLinks(text);
  if (links > 0 && links >= sections.length) {
    return { title: label, icon: "Link", detail: `${links} ${links === 1 ? "link" : "links"}` };
  }
  return {
    title: label,
    icon: "FileText",
    detail: sections.length > 0 ? `${sections.length} sections` : "",
  };
}

function fileLabel(name: string): string {
  const base = name.replace(/\.md$/, "");
  return base.charAt(0).toUpperCase() + base.slice(1);
}

// ---------------------------------------------------------------------------------------------
// One note

function NoteView({
  workspaceId,
  scope,
  file,
  directory,
  theme,
  tab,
  view,
  canEdit,
  onView,
  onBack,
  onRefresh,
}: {
  workspaceId: string;
  scope: NoteScope;
  file: NoteFile;
  directory: string;
  theme: PluginTheme;
  tab: PluginWorkspacePanelProps["tab"];
  view: "preview" | "edit";
  canEdit: boolean;
  onView: (view: "preview" | "edit") => void;
  onBack: () => void;
  onRefresh: () => void;
}) {
  const styles = useStyles(theme);
  const note = useNoteText(workspaceId, scope, file.name);
  const title = note.data ? summarize(file.name, note.data.text).title : fileLabel(file.name);
  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <IconButton icon="ArrowLeft" label="Back to notes" theme={theme} onPress={onBack} />
        <Text style={styles.headerNoteTitle} numberOfLines={1}>
          {title}
        </Text>
        {canEdit ? (
          <IconButton
            icon={view === "edit" ? "BookOpen" : "Pencil"}
            label={view === "edit" ? "Read" : "Edit"}
            theme={theme}
            onPress={() => onView(view === "edit" ? "preview" : "edit")}
          />
        ) : null}
        <IconButton icon="RefreshCw" label="Refresh" theme={theme} onPress={onRefresh} />
      </View>
      {view === "edit" ? (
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
      ) : (
        <ScrollView style={styles.scroll}>
          <Text style={styles.meta}>
            {SCOPE_LABELS[scope]} · {file.name} · edited {relativeTime(file.mtimeMs)}
          </Text>
          {note.status === "pending" ? <Loading /> : null}
          {note.status === "error" ? <Text style={styles.error}>{messageOf(note.error)}</Text> : null}
          {note.status === "success" ? (
            <ReadingView key={`${scope}/${file.name}`} text={note.data.text} theme={theme} />
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

/**
 * The note split at its `## ` headings into sections that open and close. A todo list opens at its
 * current phase and shows each phase's progress; any other note opens at its first section.
 */
function ReadingView({ text, theme }: { text: string; theme: PluginTheme }) {
  const styles = useStyles(theme);
  const { intro, sections } = outline(text);
  const todo = parseTodo(text);
  const progress = new Map(
    todo.phases.map((phase) => [
      phase.title,
      { done: phase.items.filter((item) => item.done).length, total: phase.items.length },
    ]),
  );
  const now = todo.total > 0 ? currentPhase(todo)?.phase.title : undefined;
  const [open, setOpen] = useState<ReadonlySet<number>>(() => {
    const index = now === undefined ? 0 : sections.findIndex((section) => section.title === now);
    return new Set([index === -1 ? 0 : index]);
  });

  if (sections.length === 0) {
    return (
      <View style={[styles.intro, { paddingBottom: 12 }]}>
        <Markdown>{intro || " "}</Markdown>
      </View>
    );
  }
  return (
    <View>
      {intro ? (
        <View style={styles.intro}>
          <Markdown>{intro}</Markdown>
        </View>
      ) : null}
      {sections.map((section, index) => {
        const expanded = open.has(index);
        const counts = progress.get(section.title);
        const complete = counts !== undefined && counts.done === counts.total;
        return (
          <View key={`${index}:${section.title}`} style={styles.section}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded }}
              accessibilityLabel={plainInline(section.title)}
              onPress={() =>
                setOpen((current) => {
                  const next = new Set(current);
                  if (next.has(index)) next.delete(index);
                  else next.add(index);
                  return next;
                })
              }
              style={({ pressed }) => [styles.sectionHeader, pressed ? styles.rowPressed : null]}
            >
              <Icon
                name={expanded ? "ChevronDown" : "ChevronRight"}
                size={16}
                color={theme.colors.foregroundMuted}
              />
              <Text style={styles.sectionTitle} numberOfLines={2}>
                {plainInline(section.title)}
              </Text>
              {counts ? (
                complete ? (
                  <Icon name="Check" size={16} color={theme.colors.statusSuccess} />
                ) : (
                  <Text style={styles.rowMeta}>
                    {counts.done} / {counts.total}
                  </Text>
                )
              ) : null}
            </Pressable>
            {expanded ? (
              <View style={styles.sectionBody}>
                <Markdown>{section.body || " "}</Markdown>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
