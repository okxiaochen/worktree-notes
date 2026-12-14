import type { PluginTheme } from "@getpaseo/plugin";
import { useComposers, usePaseo, useWorkspaceLayout } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { NoteSelection } from "./web";

type AskBarProps = {
  workspaceId: string;
  /** Absolute path of the note, so the agent can open it. */
  notePath: string;
  selection: NoteSelection;
  theme: PluginTheme;
};

/**
 * Shown while text is selected in a note. Sends the selection, quoted with its file and lines, to
 * the agent focused in this workspace: into its message box, or to a new side chat that opens in
 * the Explorer without interrupting it.
 */
export function AskBar({ workspaceId, notePath, selection, theme }: AskBarProps) {
  const paseo = usePaseo();
  const toast = useToast();
  const layout = useWorkspaceLayout(workspaceId);
  const agentId = useWorkspaceLayout(workspaceId, focusedAgentId);
  const selector = useMemo(() => (agentId ? { agentId } : { focused: true as const }), [agentId]);
  const [composer] = useComposers(selector);
  const [question, setQuestion] = useState("");
  const [starting, setStarting] = useState(false);
  const styles = useStyles(theme);

  const prompt = () => quotePrompt(notePath, selection, question.trim());
  const provider = composer?.agent.provider;
  const model = composer?.agent.model;
  const canSideChat = Boolean(agentId && provider && question.trim()) && !starting;

  const askInChat = async () => {
    if (!composer) return;
    composer.insertText(`${prompt()}\n`);
    setQuestion("");
    await composer.focus().catch(() => {});
  };

  const askInSideChat = async () => {
    if (!agentId || !provider) return;
    setStarting(true);
    try {
      const aside = await paseo.workspaces.ref(workspaceId).agents.create({
        config: { provider: model ? `${provider}/${model}` : provider },
        // A child agent of the focused one: it does not open a main-pane tab by itself.
        parent: agentId,
        prompt: prompt(),
      });
      layout.open(
        { panelId: "paseo/agent", params: { agentId: aside.id } },
        { placement: { type: "explorer" } },
      );
      setQuestion("");
    } catch (cause) {
      toast.error(`Could not start a side chat: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setStarting(false);
    }
  };

  const lines =
    selection.fromLine === selection.toLine
      ? `line ${selection.fromLine}`
      : `lines ${selection.fromLine}–${selection.toLine}`;

  return (
    <View style={styles.bar}>
      <Text style={styles.label}>
        {composer ? `Ask about ${lines}` : "Open an agent in this workspace to ask about the selection"}
      </Text>
      {composer ? (
        <>
          <TextInput
            value={question}
            onChangeText={setQuestion}
            placeholder="Your question (optional for Ask in chat)"
            placeholderTextColor={theme.colors.foregroundMuted}
            accessibilityLabel="Question about the selection"
            style={styles.input}
            onSubmitEditing={() => void askInChat()}
          />
          <View style={styles.actions}>
            <BarButton label="Ask in chat" theme={theme} onPress={() => void askInChat()} />
            <BarButton
              label={starting ? "Starting…" : "Side chat"}
              theme={theme}
              disabled={!canSideChat}
              onPress={() => void askInSideChat()}
            />
          </View>
        </>
      ) : null}
    </View>
  );
}

/** The agent of the focused main-pane tab, if that tab is an agent chat. */
function focusedAgentId(state: {
  focusedTabId: string | null;
  tabs: readonly { id: string; panelId: string; params: Readonly<Record<string, unknown>> }[];
}): string | null {
  const tab = state.tabs.find((candidate) => candidate.id === state.focusedTabId);
  if (tab?.panelId !== "paseo/agent") return null;
  const agentId = tab.params.agentId;
  return typeof agentId === "string" ? agentId : null;
}

export function quotePrompt(notePath: string, selection: NoteSelection, question: string): string {
  const lines =
    selection.fromLine === selection.toLine
      ? `line ${selection.fromLine}`
      : `lines ${selection.fromLine}-${selection.toLine}`;
  const quote = selection.text
    .replace(/\n+$/, "")
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
  const header = `From the note \`${notePath}\` (${lines}):\n\n${quote}`;
  return question ? `${header}\n\n${question}` : `${header}\n\n`;
}

function BarButton({
  label,
  theme,
  disabled,
  onPress,
}: {
  label: string;
  theme: PluginTheme;
  disabled?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled ? styles.buttonDisabled : null]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

function useStyles(theme: PluginTheme) {
  return useMemo(() => {
    const { colors } = theme;
    return {
      bar: {
        gap: 6,
        padding: 8,
        borderTopWidth: 1,
        borderTopColor: colors.border,
        backgroundColor: colors.surface1,
      },
      label: { color: colors.foregroundMuted, fontSize: 12 },
      input: {
        color: colors.foreground,
        backgroundColor: colors.surface0,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 6,
        paddingHorizontal: 8,
        paddingVertical: 6,
      },
      actions: { flexDirection: "row" as const, gap: 8 },
      button: {
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 6,
        backgroundColor: colors.surface2,
      },
      buttonDisabled: { opacity: 0.4 },
      buttonText: { color: colors.foreground },
    };
  }, [theme]);
}
