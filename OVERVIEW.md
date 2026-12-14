Worktree Notes adds a Notes panel to the Explorer. Each worktree gets its own notes: links to key documents such as a PRD, tech spec or test report, the current technical plan, a todo list, and any other Markdown document you or an agent want to keep. The panel shows the notes of the worktree you are in and switches when you switch worktrees.

## How it works

Notes are Markdown files in `.paseo/notes/` inside the worktree. The folder gets its own `.gitignore`, so notes never enter Git, in any repository. Creating the notes from the panel adds `resources.md`, `plan.md` and `todo.md`; any other `.md` file in the folder shows up too.

Agents are told about the notes when they open. They read them before substantial work, save plans and documents there instead of only answering in chat, and keep `todo.md` current. The panel updates as soon as a note changes on disk, whether an agent, a terminal or another client changed it.

## Editing and asking

On desktop and web, switch a note to Edit to change it. Edits save as you type. If the note changed on disk while you had unsaved edits, the panel asks whether to reload it or overwrite it.

Select text in the editor to ask about it. Ask in chat puts the note's path, the line numbers, the quoted text and your question into the focused agent's message box without sending it. Side chat starts a child agent with the same provider and model, opens it in the Explorer and leaves the main agent undisturbed.

## Limits

- Selecting text to ask works in Edit mode only.
- Phones show notes read-only.
- Providers that do not take system instructions, such as ACP providers, are not told about the notes. Codex needs 0.121.0 or later.
- Requires Paseo 0.21.3 or later. Tested on macOS and Linux.
