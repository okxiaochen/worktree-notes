Worktree Notes adds a Notes panel to the Explorer with two kinds of notes:

- **Project notes**, shared by every worktree of a project: links to key documents such as a PRD, tech spec or test report, the project's roadmap and backlog, and anything else that outlives one branch.
- **Worktree notes**, one set per worktree: the technical plan and todo list for the work on that branch.

The panel shows every note on one page, grouped by Project and Worktree, each with a one-line summary such as "8 links" or "10 open · phase 2 of 9". Press a note to expand or collapse it in place. A todo list expands to its progress and current phase, with the open tasks first, which you can tick off right there. Other notes fold at each `## ` heading. Notes that stay compact start expanded; long notes without headings and empty notes start collapsed. Worktree notes switch when you switch worktrees; project notes stay the same.

## How it works

Notes are Markdown files outside Git:

| Notes | Folder | Created with |
| --- | --- | --- |
| Project | `.paseo/project-notes/` in the project's root checkout | `resources.md`, `todo.md` |
| Worktree | `.paseo/notes/` in the worktree | `plan.md`, `todo.md` |

Each folder gets its own `.gitignore`, so notes never enter Git, in any repository. Any other `.md` file in either folder shows up too.

Agents are told about both folders when they open. They read the notes before substantial work, save long-lived documents in the project notes and branch work in the worktree notes instead of only answering in chat, and keep both todo lists current as they go.

After a turn in which an agent changed files or ran commands but left both `todo.md` files untouched, the plugin asks it once to update the list; the agent updates it or replies "no change". The reminder shows in the chat. Turn it off under Settings → Plugins → Worktree Notes. The panel updates as soon as a note changes on disk, whether an agent, a terminal or another client changed it.

## Where your notes go

Notes stay on the machine that runs the Paseo daemon, in the two folders above. The plugin sends nothing over the network. Agents read the notes like any other file, so what an agent reads, and the text you send with Ask in chat or Side chat, goes to that agent's provider as part of its prompt.

Installing runs `npm ci` once on the daemon host to fetch the CodeMirror editor packages listed in the plugin's lock file.

## Editing and asking

On desktop and web, press a note's pencil to edit it. Edits save as you type. If the note changed on disk while you had unsaved edits, the panel asks whether to reload it or overwrite it.

Select text in the editor to ask about it. Ask in chat puts the note's path, the line numbers, the quoted text and your question into the focused agent's message box without sending it. Side chat starts a child agent with the same provider and model, opens it in the Explorer and leaves the main agent undisturbed.

## Limits

- Selecting text to ask works in Edit mode only.
- The overview reads todo lists as `## ` phases of `- [ ]` tasks.
- Phones show notes read-only.
- Providers that do not take system instructions, such as ACP providers, are not told about the notes. Codex needs 0.121.0 or later.
- Requires Paseo 0.21.3 or later. Tested on macOS and Linux.
