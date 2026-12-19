import type { PluginServerContext } from "@getpaseo/plugin/server";
import { initNotesHandler, listNotesHandler, readNoteHandler, writeNoteHandler } from "./server/notes";
import { appendNotesInstructions } from "./server/agent-instructions";
import { watchNotesHandler } from "./server/watch";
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
  const removers = [server.addHook("agent.open.before", appendNotesInstructions)];
  return () => {
    for (const remove of removers) remove();
  };
}
