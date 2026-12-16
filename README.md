# Worktree Notes

A [Paseo](https://github.com/getpaseo/paseo) plugin: a Notes panel in the Explorer with project notes shared by every worktree (`.paseo/project-notes/` in the project root) and notes for each worktree (`.paseo/notes/`), all kept out of Git. See [OVERVIEW.md](OVERVIEW.md) for what it does.

## Install

Requires Paseo 0.21.3 or later with plugins enabled (`"pluginsEnabled": true` in `$PASEO_HOME/config.json`, then `paseo reload`). Install from Git, or paste the same source into **Settings → Plugins → Plugin source**:

```bash
paseo plugin add git:okxiaochen/worktree-notes
```

Or from a local checkout:

```bash
paseo plugin install /path/to/worktree-notes
```

Installing runs `npm ci --omit=dev --ignore-scripts` (the `build` step in `paseo-plugin.json`) to fetch the CodeMirror packages, so the daemon host needs npm. React, React Native, zod and the Paseo SDK come from Paseo itself and stay in `devDependencies`.

The first time the app loads the plugin it asks whether to allow it. In the Explorer, open the `+` menu and pick Notes.

## Develop

```bash
npm install
npm run typecheck
npm run check:watch   # checks the notes folder watcher on this machine
```

After changing code, run `paseo plugin reload worktree-notes`. Use a dev daemon (`npm run dev:server` in a Paseo checkout) rather than the daemon that runs your agents.

| Path                           | What it holds                                                              |
| ------------------------------ | -------------------------------------------------------------------------- |
| `shared/notes.ts`              | RPC and subscription contracts                                             |
| `server/notes.ts`              | List, read, write and create notes; resolves both folders from the workspace |
| `server/watch.ts`              | The folder watcher shared by every panel showing the same folder           |
| `server/agent-instructions.ts` | The `agent.open.before` hook that tells agents about the notes             |
| `server/todo-nudge.ts`         | The turn hooks that remind an agent to update its todo list                |
| `shared/settings.ts`           | The reminder setting                                                       |
| `client/notes-panel.tsx`       | The overview, the current-phase card and the reading view                  |
| `client/note-editor.tsx`       | The editor: autosave and the changed-on-disk prompt                        |
| `client/outline.ts`            | Reads titles, sections and todo phases out of a note's Markdown            |
| `client/settings-screen.tsx`   | The settings screen                                                        |
| `client/ask-bar.tsx`           | Ask in chat and Side chat for selected text                                |
| `client/web.ts`                | CodeMirror; the only file that touches the DOM                             |

### Why the watcher looks the way it does

- It watches the notes folder itself, one level deep. Linux spends one inotify watch per watched directory, and notes have no subfolders.
- It watches the folder, not each file. Editors and agents save by writing a temp file and renaming it, which ends a watch on the old file.
- It rereads the whole folder after a short debounce instead of trusting event details. macOS merges events and can omit the file name.
- It polls every 3 seconds while the folder is missing or `fs.watch` fails (for example ENOSPC when Linux runs out of inotify watches), and watches again once the folder is back. While watching, it also polls every 15 seconds in case an event is lost.

### Check the watcher on Linux

From a Mac with Docker:

```bash
docker run --rm -v "$PWD":/src:ro node:22-bookworm-slim bash -c 'mkdir /work && cd /src && tar --exclude=node_modules --exclude=.git --exclude=.paseo -cf - . | tar -xf - -C /work && cd /work && npm ci && npm run check:watch'
```

Add `-e WATCH_FAILS=1` to make every `fs.watch` throw ENOSPC and check that polling alone keeps up.

### Agents and the Claude login

A dev daemon started from inside the Claude desktop app inherits its `CLAUDE*` environment variables, and the Claude agents it starts cannot use your login. Start the dev daemon from your own terminal, and log in the `claude` command line with `claude auth login`.
