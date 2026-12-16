import { type FSWatcher, watch } from "node:fs";
import { stat } from "node:fs/promises";
import type { SubscriptionInput } from "@getpaseo/plugin";
import type { PluginSubscriptionContext } from "@getpaseo/plugin/server";
import type { NotesListing, notesWatchSubscription } from "../shared/notes";
import { notesDirectory, readListing } from "./notes";

/** Events arrive in bursts (temp file, rename, several writes); rescan once they settle. */
const DEBOUNCE_MS = 150;
/** How often to look while the folder is missing or the watcher has failed. */
const POLL_MS = 3_000;
/** How often to look while watching, in case the platform drops an event. */
const SAFETY_POLL_MS = 15_000;

type Listener = (listing: NotesListing) => void;

/**
 * Watches one notes folder for every subscriber that shows it.
 *
 * - Watches the folder itself, one level, never recursively: Linux spends one inotify watch per
 *   watched directory, and notes have no subfolders.
 * - Watches the folder, not each file: editors and agents save by writing a temp file and renaming
 *   it, which ends a watch on the old file.
 * - Ignores what an event says and rereads the whole folder: macOS merges events and can omit the
 *   file name.
 * - Polls when the folder is missing or the watcher fails (folder removed, inotify limit reached),
 *   and starts watching again once the folder is back.
 */
class NotesFolderWatch {
  private readonly listeners = new Set<Listener>();
  private watcher: FSWatcher | null = null;
  private watchedInode: number | null = null;
  private debounce: ReturnType<typeof setTimeout> | undefined;
  private poll: ReturnType<typeof setTimeout> | undefined;
  private scanning = false;
  private scanAgain = false;
  private closed = false;
  private signature: string | null = null;
  private latest: NotesListing | null = null;

  constructor(readonly directory: string) {}

  add(listener: Listener): void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) void this.scan();
    else if (this.latest) listener(this.latest);
  }

  /** Returns true once nobody listens and the watch is closed. */
  remove(listener: Listener): boolean {
    this.listeners.delete(listener);
    if (this.listeners.size > 0) return false;
    this.close();
    return true;
  }

  private close(): void {
    this.closed = true;
    clearTimeout(this.debounce);
    clearTimeout(this.poll);
    this.stopWatching();
  }

  private scheduleScan(): void {
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => void this.scan(), DEBOUNCE_MS);
  }

  private async scan(): Promise<void> {
    if (this.scanning) {
      this.scanAgain = true;
      return;
    }
    this.scanning = true;
    try {
      do {
        this.scanAgain = false;
        try {
          const listing = await readListing(this.directory);
          if (this.closed) return;
          await this.followFolder(listing.exists);
          this.publish(listing);
        } catch (cause) {
          console.warn(`[worktree-notes] could not read ${this.directory}: ${messageOf(cause)}`);
        }
      } while (this.scanAgain && !this.closed);
    } finally {
      this.scanning = false;
      if (!this.closed) {
        clearTimeout(this.poll);
        this.poll = setTimeout(() => void this.scan(), this.watcher ? SAFETY_POLL_MS : POLL_MS);
      }
    }
  }

  private publish(listing: NotesListing): void {
    const signature = signatureOf(listing);
    if (signature === this.signature) return;
    this.signature = signature;
    this.latest = listing;
    for (const listener of this.listeners) listener(listing);
  }

  /** Watches the folder while it exists; a folder removed and created again gets a new watcher. */
  private async followFolder(exists: boolean): Promise<void> {
    if (!exists) {
      this.stopWatching();
      return;
    }
    let inode: number;
    try {
      inode = (await stat(this.directory)).ino;
    } catch {
      this.stopWatching();
      return;
    }
    if (this.closed || (this.watcher && inode === this.watchedInode)) return;
    this.stopWatching();
    try {
      const watcher = watch(this.directory, { persistent: false }, () => this.scheduleScan());
      watcher.on("error", (cause) => {
        console.warn(`[worktree-notes] watcher failed, polling ${this.directory}: ${messageOf(cause)}`);
        if (this.watcher === watcher) this.stopWatching();
        this.scheduleScan();
      });
      this.watcher = watcher;
      this.watchedInode = inode;
    } catch (cause) {
      // For example ENOSPC when Linux is out of inotify watches. Polling covers it.
      console.warn(`[worktree-notes] cannot watch ${this.directory}, polling: ${messageOf(cause)}`);
    }
  }

  private stopWatching(): void {
    this.watcher?.close();
    this.watcher = null;
    this.watchedInode = null;
  }
}

const watches = new Map<string, NotesFolderWatch>();

/** One watch per notes folder, shared by every subscriber showing it: all worktrees of a project share its project folder. */
export function follow(directory: string, listener: Listener): () => void {
  let folder = watches.get(directory);
  if (!folder) {
    folder = new NotesFolderWatch(directory);
    watches.set(directory, folder);
  }
  folder.add(listener);
  const watched = folder;
  return () => {
    if (watched.remove(listener) && watches.get(directory) === watched) watches.delete(directory);
  };
}

export async function watchNotesHandler(
  { workspaceId, scope }: SubscriptionInput<typeof notesWatchSubscription>,
  context: PluginSubscriptionContext<NotesListing>,
): Promise<() => void> {
  const directory = await notesDirectory(workspaceId, scope, context);
  return follow(directory, (listing) => {
    context.push(listing).catch((cause: unknown) => {
      if (!context.signal.aborted) console.warn(`[worktree-notes] push failed: ${messageOf(cause)}`);
    });
  });
}

function signatureOf(listing: NotesListing): string {
  return JSON.stringify([listing.exists, listing.files.map((file) => [file.name, file.mtimeMs])]);
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
