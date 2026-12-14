/**
 * Checks the notes folder watcher on this machine's file system: `npm run check:watch`.
 * Run it on macOS and on Linux (see README). Exits non-zero when a step times out.
 */
import { appendFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { NotesListing } from "../shared/notes";
import { follow } from "../server/watch";

/**
 * `WATCH_FAILS=1` makes every `fs.watch` throw ENOSPC, as Linux does when it runs out of inotify
 * watches, to check that polling alone still sees every change.
 */
const WATCH_FAILS = process.env.WATCH_FAILS === "1";
if (WATCH_FAILS) {
  const fs = require("node:fs") as typeof import("node:fs");
  fs.watch = (() => {
    throw Object.assign(new Error("ENOSPC: System limit for number of file watchers reached"), {
      code: "ENOSPC",
    });
  }) as typeof fs.watch;
}

/** A change the watcher sees arrives after its 150 ms debounce; well under this. */
const WATCHED_MS = WATCH_FAILS ? 5_000 : 1_000;
/** A missing folder is polled every 3 s. */
const POLLED_MS = 5_000;

let latest: NotesListing | null = null;
let waiter: (() => void) | null = null;

const names = () => (latest?.files ?? []).map((file) => file.name).join(",");
const mtime = (name: string) => latest?.files.find((file) => file.name === name)?.mtimeMs;
let failed = false;

async function step(label: string, limitMs: number, action: () => Promise<void>, done: () => boolean) {
  const started = Date.now();
  await action();
  while (!done()) {
    const left = limitMs - (Date.now() - started);
    if (left <= 0) {
      console.log(`FAIL ${label}: nothing after ${limitMs} ms (exists=${latest?.exists}, files=${names()})`);
      failed = true;
      return;
    }
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, left);
      waiter = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }
  console.log(`ok   ${label} (${Date.now() - started} ms)`);
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<boolean> {
const root = await mkdtemp(path.join(tmpdir(), "worktree-notes-check-"));
const directory = path.join(root, ".paseo", "notes");
const stop = follow(directory, (listing) => {
  latest = listing;
  waiter?.();
});
try {
  console.log(
    `${process.platform} ${process.arch}, node ${process.version}${WATCH_FAILS ? ", fs.watch fails" : ""}, ${directory}`,
  );
  await step("missing folder reported", POLLED_MS, async () => {}, () => latest?.exists === false);
  await step(
    "folder created, then seen",
    POLLED_MS,
    async () => {
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, "plan.md"), "# Plan\n");
    },
    () => names() === "plan.md",
  );
  // Give the new watcher a moment to attach before timing it.
  await pause(300);

  let before = mtime("plan.md");
  await step(
    "atomic save (temp file + rename)",
    WATCHED_MS,
    async () => {
      await pause(20);
      const temporary = path.join(directory, "plan.md.tmp");
      await writeFile(temporary, "# Plan\n\nSaved by an editor.\n");
      await rename(temporary, path.join(directory, "plan.md"));
    },
    () => mtime("plan.md") !== before && names() === "plan.md",
  );

  before = mtime("plan.md");
  await step(
    "append in place",
    WATCHED_MS,
    async () => {
      await pause(20);
      await appendFile(path.join(directory, "plan.md"), "- appended\n");
    },
    () => mtime("plan.md") !== before,
  );

  await step(
    "new note",
    WATCHED_MS,
    () => writeFile(path.join(directory, "todo.md"), "# Todo\n"),
    () => names() === "plan.md,todo.md",
  );
  await step(
    "deleted note",
    WATCHED_MS,
    () => rm(path.join(directory, "todo.md")),
    () => names() === "plan.md",
  );
  await step(
    "ignores non-notes (no event expected, checks listing only)",
    WATCHED_MS,
    () => writeFile(path.join(directory, "scratch.txt"), "x"),
    () => names() === "plan.md",
  );
  await step(
    "folder removed",
    POLLED_MS,
    () => rm(directory, { recursive: true }),
    () => latest?.exists === false,
  );
  await step(
    "folder back",
    POLLED_MS,
    async () => {
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, "plan.md"), "# Plan again\n");
    },
    () => names() === "plan.md",
  );
  await pause(300);
  await step(
    "watching again after the folder came back",
    WATCHED_MS,
    () => writeFile(path.join(directory, "resources.md"), "# Resources\n"),
    // Default notes are listed first, in the order resources, plan, todo.
    () => names() === "resources.md,plan.md",
  );
} finally {
  stop();
  await rm(root, { recursive: true, force: true });
}

return !failed;
}

void main().then((passed) => {
  console.log(passed ? "PASSED" : "FAILED");
  process.exit(passed ? 0 : 1);
});
