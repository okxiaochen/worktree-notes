import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Pressable, Text } from "react-native";
import type { NoteScope } from "../shared/notes";

export const notesKey = (workspaceId: string, scope: NoteScope) =>
  ["notes", workspaceId, scope] as const;
export const noteKey = (workspaceId: string, scope: NoteScope, name: string) =>
  ["notes", workspaceId, scope, "file", name] as const;

export function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function TextButton({
  label,
  theme,
  primary,
  onPress,
}: {
  label: string;
  theme: PluginTheme;
  primary?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={primary ? styles.primaryButton : styles.button}
    >
      <Text style={primary ? styles.primaryButtonText : styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  theme,
  onPress,
}: {
  icon: string;
  label: string;
  theme: PluginTheme;
  onPress: () => void;
}) {
  const styles = useStyles(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.iconButton, pressed ? styles.iconButtonPressed : null]}
    >
      <Icon name={icon} size={16} color={theme.colors.foregroundMuted} />
    </Pressable>
  );
}

/**
 * Follows Paseo's design rules: weight and color carry hierarchy, not size; names of groups are
 * medium, everything inside is normal; one border around a group of rows, a divider between rows.
 */
export function useStyles(theme: PluginTheme) {
  return useMemo(() => {
    const { colors } = theme;
    const sm = theme.fontSize?.sm ?? 12;
    const base = theme.fontSize?.base ?? 14;
    return {
      panel: { flex: 1, minHeight: 0, backgroundColor: colors.surface0 },
      header: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        minHeight: 40,
        paddingHorizontal: 8,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      },
      headerTitle: { flex: 1, color: colors.foreground, fontSize: base, fontWeight: "500" as const },
      headerNoteTitle: { flex: 1, color: colors.foreground, fontSize: base },
      scroll: { flex: 1, minHeight: 0 },
      scrollContent: { padding: 12, gap: 16 },
      group: { gap: 8 },
      groupLabel: { color: colors.foreground, fontSize: sm, fontWeight: "500" as const },
      card: {
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: 8,
        backgroundColor: colors.surface1,
        overflow: "hidden" as const,
      },
      row: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 12,
        paddingHorizontal: 12,
        paddingVertical: 12,
      },
      rowDivider: { borderTopWidth: 1, borderTopColor: colors.border },
      rowPressed: { backgroundColor: colors.surface2 },
      rowText: { flex: 1, minWidth: 0, gap: 2 },
      rowTitle: { color: colors.foreground, fontSize: base },
      rowMeta: { color: colors.foregroundMuted, fontSize: sm },
      addRowText: { color: colors.foregroundMuted, fontSize: base },
      itemHeader: { flexDirection: "row" as const, alignItems: "center" as const, paddingRight: 8 },
      itemToggle: {
        flex: 1,
        minWidth: 0,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingLeft: 10,
        paddingRight: 4,
        paddingVertical: 10,
      },
      itemBody: { paddingHorizontal: 12, paddingBottom: 12 },
      foldList: { gap: 2 },
      foldHeader: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        paddingVertical: 6,
        borderRadius: 6,
      },
      foldTitle: { flex: 1, color: colors.foreground, fontSize: base },
      foldBody: { paddingLeft: 20, paddingBottom: 6 },
      progressRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingBottom: 4,
      },
      now: { padding: 12, gap: 8 },
      nowHeader: { flexDirection: "row" as const, alignItems: "center" as const, gap: 8 },
      nowTitle: { color: colors.foreground, fontSize: base, fontWeight: "500" as const },
      track: { height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: "hidden" as const },
      fill: { height: 4, borderRadius: 2, backgroundColor: colors.statusSuccess },
      task: { flexDirection: "row" as const, alignItems: "flex-start" as const, gap: 8, paddingVertical: 4 },
      taskText: { flex: 1, color: colors.foreground, fontSize: base, lineHeight: base * 1.45 },
      taskDone: { color: colors.foregroundMuted, textDecorationLine: "line-through" as const },
      meta: { color: colors.foregroundMuted, fontSize: sm, paddingHorizontal: 12, paddingTop: 12 },
      intro: { paddingHorizontal: 12, paddingTop: 8 },
      section: { borderBottomWidth: 1, borderBottomColor: colors.border },
      sectionHeader: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
      },
      sectionTitle: { flex: 1, color: colors.foreground, fontSize: base, fontWeight: "500" as const },
      sectionBody: { paddingLeft: 36, paddingRight: 12, paddingBottom: 12 },
      empty: { padding: 16, gap: 12 },
      muted: { color: colors.foregroundMuted, fontSize: base },
      error: { color: colors.statusDanger, padding: 12 },
      body: { flex: 1, minHeight: 0 },
      editor: { flex: 1, minHeight: 0 },
      banner: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 6,
        backgroundColor: colors.surface1,
      },
      bannerText: { flex: 1, color: colors.foreground },
      iconButton: { padding: 6, borderRadius: 6 },
      iconButtonPressed: { backgroundColor: colors.surface2 },
      button: { paddingHorizontal: 8, paddingVertical: 4 },
      buttonText: { color: colors.accent },
      primaryButton: {
        alignSelf: "flex-start" as const,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 6,
        backgroundColor: colors.accent,
      },
      primaryButtonText: { color: colors.accentForeground },
    };
  }, [theme]);
}
