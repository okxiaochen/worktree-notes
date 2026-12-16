import type { PluginClientContext } from "@getpaseo/plugin/client";
import { NotesPanel } from "./client/notes-panel";
import { ReminderSettings } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: "notes",
    title: "Notes",
    icon: "NotebookPen",
    locations: ["explorer"],
    minWidth: 280,
    Component: NotesPanel,
  });
  client.addSettingsScreen({
    id: "reminders",
    title: "Reminders",
    icon: "BellRing",
    Component: ReminderSettings,
  });
  return () => {};
}
