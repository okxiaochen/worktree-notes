import type { PluginServerContext } from "@getpaseo/plugin/server";
import { initNotesHandler, listNotesHandler, readNoteHandler, writeNoteHandler } from "./server/notes";
import { notesInitRpc, notesListRpc, notesReadRpc, notesWriteRpc } from "./shared/notes";

export default function contribute(server: PluginServerContext) {
  server.handle(notesListRpc, listNotesHandler);
  server.handle(notesInitRpc, initNotesHandler);
  server.handle(notesReadRpc, readNoteHandler);
  server.handle(notesWriteRpc, writeNoteHandler);
  return () => {};
}
