import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import { Loading, SettingsCard, SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Text } from "react-native";
import { reminderSettings } from "../shared/settings";

export function ReminderSettings(_props: PluginSurfaceProps) {
  const settings = useSettings(reminderSettings);
  if (settings.status === "loading") return <Loading />;
  if (settings.status !== "ready") {
    return <Text>{String(settings.error)}</Text>;
  }
  return (
    <SettingsSection title="Agents">
      <SettingsCard>
        <SettingsSwitch
          label="Remind agents to update todo.md"
          hint="After a turn that changed files but left todo.md untouched, Paseo asks the agent to update it. The reminder shows in the chat."
          value={settings.values.todoNudge}
          disabled={settings.saving}
          error={settings.saveError ?? undefined}
          onValueChange={(todoNudge) =>
            void settings.save({ ...settings.values, todoNudge }, settings.revision)
          }
        />
      </SettingsCard>
    </SettingsSection>
  );
}
