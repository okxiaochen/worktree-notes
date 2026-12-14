import type { PluginTheme } from "@getpaseo/plugin";
import type { EditorView, EditorViewConfig } from "@codemirror/view";
import { Platform } from "react-native";

export interface NoteEditorHandle {
  /** Replaces the editor's text without reporting it as an edit. */
  setText(text: string): void;
  destroy(): void;
}

/**
 * Mounts a CodeMirror Markdown editor. DOM code stays in this file; native never evaluates the
 * editor dependencies and gets `null`.
 */
export function mountEditor(
  parent: unknown,
  text: string,
  theme: PluginTheme,
  onChange: (text: string) => void,
): NoteEditorHandle | null {
  if (Platform.OS !== "web" || !parent) return null;
  const { EditorState } = require("@codemirror/state") as typeof import("@codemirror/state");
  const { EditorView, keymap } = require("@codemirror/view") as typeof import("@codemirror/view");
  const { defaultKeymap, history, historyKeymap } =
    require("@codemirror/commands") as typeof import("@codemirror/commands");
  const { markdown } =
    require("@codemirror/lang-markdown") as typeof import("@codemirror/lang-markdown");
  const { syntaxHighlighting, defaultHighlightStyle } =
    require("@codemirror/language") as typeof import("@codemirror/language");
  let applyingHostText = false;
  const view: EditorView = new EditorView({
    parent: parent as EditorViewConfig["parent"],
    state: EditorState.create({
      doc: text,
      extensions: [
        markdown(),
        syntaxHighlighting(defaultHighlightStyle),
        history(),
        keymap.of([...defaultKeymap, ...historyKeymap]),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": "Note editor" }),
        EditorView.theme({
          "&": {
            height: "100%",
            color: theme.colors.foreground,
            backgroundColor: theme.colors.surface0,
          },
          "&.cm-focused": { outline: "none" },
          ".cm-scroller": { overflow: "auto" },
          ".cm-content": { padding: "12px", caretColor: theme.colors.foreground },
        }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged && !applyingHostText) onChange(update.state.doc.toString());
        }),
      ],
    }),
  });
  return {
    setText(next) {
      if (view.state.doc.toString() === next) return;
      applyingHostText = true;
      try {
        // Replace only the part that differs, so the cursor and scroll stay put when an agent
        // appends a line or edits elsewhere in the note.
        const current = view.state.doc.toString();
        let start = 0;
        while (start < current.length && start < next.length && current[start] === next[start]) start++;
        let end = 0;
        while (
          end < current.length - start &&
          end < next.length - start &&
          current[current.length - 1 - end] === next[next.length - 1 - end]
        ) {
          end++;
        }
        view.dispatch({
          changes: { from: start, to: current.length - end, insert: next.slice(start, next.length - end) },
        });
      } finally {
        applyingHostText = false;
      }
    },
    destroy() {
      view.destroy();
    },
  };
}
