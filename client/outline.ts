/** Reading a note's Markdown into what the panel shows: title, sections, todo progress. */

export type Section = { title: string; body: string };
export type Outline = { title: string | null; intro: string; sections: Section[] };

export type TodoItem = { text: string; done: boolean; line: number };
export type TodoPhase = { title: string; items: TodoItem[] };
export type Todo = { phases: TodoPhase[]; done: number; total: number; stray: number };

const HEADING_1 = /^#\s+(.+?)\s*#*\s*$/;
const HEADING_2 = /^##\s+(.+?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;
const TASK = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/;
/** The one italic line a note template opens with, saying what belongs in the note. */
const HINT = /^([_*])(?![\s_*]).*\1$/;

/** Splits at `## ` headings, skipping fenced code. The first `# ` heading becomes the title. */
export function outline(text: string): Outline {
  const lines = text.split("\n");
  let title: string | null = null;
  const intro: string[] = [];
  const sections: { title: string; lines: string[] }[] = [];
  let inFence = false;
  for (const line of lines) {
    if (FENCE.test(line)) inFence = !inFence;
    const h1: RegExpExecArray | null = !inFence && title === null && sections.length === 0 ? HEADING_1.exec(line) : null;
    if (h1) {
      title = h1[1]!;
      continue;
    }
    const h2 = inFence ? null : HEADING_2.exec(line);
    if (h2) {
      sections.push({ title: h2[1]!, lines: [] });
      continue;
    }
    (sections.at(-1)?.lines ?? intro).push(line);
  }
  return {
    title,
    intro: intro.join("\n").trim(),
    sections: sections.map((section) => ({ title: section.title, body: section.lines.join("\n").trim() })),
  };
}

/**
 * Checkbox items grouped by their `## ` heading; items before any heading form an untitled phase.
 * `stray` counts the lines that are none of those, which the view below shows rather than hides.
 */
export function parseTodo(text: string): Todo {
  const phases: TodoPhase[] = [];
  let current: TodoPhase | null = null;
  let inFence = false;
  let stray = 0;
  // Lines before the first phase or task: one line of preface is the note's own, more is drift.
  let preface = 0;
  text.split("\n").forEach((line, index) => {
    const fence = FENCE.test(line);
    if (fence || inFence) {
      // A code block in a todo list is not a task either.
      if (fence) inFence = !inFence;
      stray += 1;
      return;
    }
    const h2 = HEADING_2.exec(line);
    if (h2) {
      current = { title: h2[1]!, items: [] };
      phases.push(current);
      return;
    }
    const task = TASK.exec(line);
    if (!task || !task[2]!.trim()) {
      // Blank lines, the title and the hint line are scaffolding; an empty checkbox is too.
      const trimmed = line.trim();
      if (!trimmed || task || HEADING_1.test(trimmed) || HINT.test(trimmed)) return;
      if (phases.length === 0) preface += 1;
      else stray += 1;
      return;
    }
    if (!current) {
      current = { title: "", items: [] };
      phases.push(current);
    }
    current.items.push({ text: task[2]!.trim(), done: task[1] !== " ", line: index });
  });
  const items = phases.flatMap((phase) => phase.items);
  return {
    phases: phases.filter((phase) => phase.items.length > 0),
    done: items.filter((item) => item.done).length,
    total: items.length,
    stray: stray + Math.max(0, preface - 1),
  };
}

/** The first phase that still has open items. */
export function currentPhase(todo: Todo): { phase: TodoPhase; index: number } | null {
  const index = todo.phases.findIndex((phase) => phase.items.some((item) => !item.done));
  return index === -1 ? null : { phase: todo.phases[index]!, index };
}

/** Flips the checkbox on one line; returns null when that line is no longer a task. */
export function toggleTask(text: string, line: number, done: boolean): string | null {
  const lines = text.split("\n");
  const current = lines[line];
  if (current === undefined || !TASK.test(current)) return null;
  lines[line] = current.replace(/\[([ xX])\]/, done ? "[x]" : "[ ]");
  return lines.join("\n");
}

export function countLinks(text: string): number {
  const markdown = text.match(/\]\((?:https?:|\.{0,2}\/|[\w.-]+\.\w+)[^)]*\)/g)?.length ?? 0;
  const bare = text.replace(/\]\([^)]*\)/g, "").match(/https?:\/\/\S+/g)?.length ?? 0;
  return markdown + bare;
}

/** Inline Markdown reduced to plain text, for one-line labels. */
export function plainInline(text: string): string {
  return text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_~`]+/g, "")
    .trim();
}

export function relativeTime(mtimeMs: number, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - mtimeMs) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

/**
 * True when a note holds nothing but its heading and template scaffolding: empty table rows,
 * table header and separator lines, and empty checkboxes.
 */
export function isEmptyNote(text: string): boolean {
  const lines = text.split("\n").filter((line) => {
    const trimmed = line.trim();
    if (!trimmed || HEADING_1.test(trimmed)) return false;
    if (/^\|?[\s|:-]*\|?$/.test(trimmed)) return false;
    if (/^[-*+]\s+\[[ xX]\]\s*$/.test(trimmed)) return false;
    if (HINT.test(trimmed)) return false;
    return true;
  });
  // A table whose only remaining line is its header row is still empty.
  return lines.length === 0 || (lines.length === 1 && /^\|.*\|$/.test(lines[0]!.trim()));
}
