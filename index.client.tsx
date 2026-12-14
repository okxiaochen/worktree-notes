import type { PluginClientContext } from "@getpaseo/plugin/client";
import { NotesPanel } from "./client/notes-panel";

export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: "notes",
    title: "Notes",
    icon: "NotebookPen",
    locations: ["explorer"],
    minWidth: 280,
    Component: NotesPanel,
  });
  return () => {};
}
