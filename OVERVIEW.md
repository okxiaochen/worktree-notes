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

The three notes created for you have a shape and open with one italic line that says it: `resources.md` holds links and pointers, `plan.md` the current approach and the decisions behind it, `todo.md` nothing but `- [ ]` tasks under `## ` phases. Anything that does not fit goes in a note of its own, which can look however you like. A todo list that picked up prose or a table says so under its progress bar — "3 lines that aren't tasks" — instead of quietly hiding them.

Agents are told about both folders when they open, and about each note's shape: links in `resources.md`, the approach in `plan.md`, only tasks in `todo.md`, everything else in a note of its own. They read the notes before substantial work, write to them when the work changes rather than every turn, and keep the todo lists honest: tick what is done, add only work that is really still open. The plugin never sends a message to an agent on its own.

The panel updates as soon as a note changes on disk, whether an agent, a terminal or another client changed it.

## Where your notes go

Notes stay on the machine that runs the Paseo daemon, in the two folders above. The plugin sends nothing over the network. Agents read the notes like any other file, so what an agent reads, and the text you send with Ask in chat or Side chat, goes to that agent's provider as part of its prompt.

Installing runs `npm ci` once on the daemon host to fetch the CodeMirror editor packages listed in the plugin's lock file.

## Editing and asking

On desktop and web, press a note's pencil to edit it. Edits save as you type. If the note changed on disk while you had unsaved edits, the panel asks whether to reload it or overwrite it.

Select text in the editor to ask about it. Ask in chat puts the note's path, the line numbers, the quoted text and your question into the focused agent's message box without sending it. Side chat starts a child agent with the same provider and model, opens it in the Explorer and leaves the main agent undisturbed.

## Limits

- Selecting text to ask works in Edit mode only.
- Todo lists are read as `## ` phases of `- [ ]` tasks; anything else in them is counted, not shown.
- Phones show notes read-only.
- Providers that do not take system instructions, such as ACP providers, are not told about the notes. Codex needs 0.121.0 or later.
- Requires Paseo 0.21.3 or later. Tested on macOS and Linux.
