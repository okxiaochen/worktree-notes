import type { PluginServerContext } from "@getpaseo/plugin/server";
import { initNotesHandler, listNotesHandler, readNoteHandler, writeNoteHandler } from "./server/notes";
import { appendNotesInstructions } from "./server/agent-instructions";
import { TodoNudge } from "./server/todo-nudge";
import { watchNotesHandler } from "./server/watch";
import { reminderSettings } from "./shared/settings";
import {
  notesInitRpc,
  notesListRpc,
  notesReadRpc,
  notesWatchSubscription,
  notesWriteRpc,
} from "./shared/notes";

export default function contribute(server: PluginServerContext) {
  server.handle(notesListRpc, listNotesHandler);
  server.handle(notesInitRpc, initNotesHandler);
  server.handle(notesReadRpc, readNoteHandler);
  server.handle(notesWriteRpc, writeNoteHandler);
  server.handle(notesWatchSubscription, watchNotesHandler);
  const settings = server.registerSettings(reminderSettings);
  const nudge = new TodoNudge(async () => {
    const current = await settings.read();
    return current.status === "ready" ? current.values.todoNudge : true;
  });
  const removers = [
    server.addHook("agent.open.before", appendNotesInstructions),
    server.addHook("agent.turn.before", nudge.turnBefore),
    server.addHook("agent.turn.after", nudge.turnAfter),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
