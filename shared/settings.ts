import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const reminderSettings = defineSettings({
  id: "reminders",
  scope: "host",
  version: 1,
  schema: z.object({
    /** After a turn that changed files but not todo.md, ask the agent to update it. */
    todoNudge: z.boolean().default(true),
  }),
});
