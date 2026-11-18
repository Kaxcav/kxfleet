import type { PropsWithChildren, ReactNode } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { OPEN_SETTINGS_LABEL } from "../features/permissoes/mensagens";
import { tokens, useColors } from "./theme";
import { salvoLabel, TEXTOS } from "./textos";

export function Screen({ children, scroll = true, style }: PropsWithChildren<{ scroll?: boolean; style?: StyleProp<ViewStyle> }>) {
  const colors = useColors();
  const content = scroll ? (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.content, style]}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel="Conteúdo da tela"
    >
      {children}
    </ScrollView>
  ) : <View style={[styles.flex, styles.content, style]}>{children}</View>;
  return <SafeAreaView style={[styles.flex, { backgroundColor: colors.background }]}>{content}</SafeAreaView>;
}

export function Header({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.header}>
      <View style={styles.flex}>
        <Text accessibilityRole="header" style={[styles.title, { color: colors.foreground }]}>{title}</Text>
        {subtitle ? <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>{subtitle}</Text> : null}
      </View>
      {action}
    </View>
  );
}

export function Button({
  label,
  onPress,
  variant = "primary",
  disabled = false,
  loading = false,
  testID,
  style,
  large = false,
}: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger" | "ghost";
  /** Botão grande (ação principal da tela). */
  large?: boolean;
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const backgroundColor = variant === "primary"
    ? colors.primary
    : variant === "danger"
      ? colors.destructive
      : variant === "secondary" ? colors.secondary : colors.card;
  const foreground = variant === "primary"
    ? colors.primaryForeground
    : variant === "danger" ? colors.destructiveForeground : colors.secondaryForeground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      testID={testID}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        large ? styles.buttonLarge : undefined,
        { backgroundColor, borderColor: colors.border, opacity: disabled ? 0.5 : pressed ? 0.8 : 1 },
        style,
      ]}
    >
      {loading
        ? <ActivityIndicator accessibilityLabel={`${label}: carregando`} color={foreground} />
        : <Text maxFontSizeMultiplier={1.4} style={[styles.buttonText, large ? styles.buttonTextLarge : undefined, { color: foreground }]}>{label}</Text>}
    </Pressable>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  placeholder,
  secureTextEntry = false,
  keyboardType = "default",
  autoCapitalize = "none",
  multiline = false,
  testID,
  prefix,
  suffix,
  maxLength,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  secureTextEntry?: boolean;
  keyboardType?: KeyboardTypeOptions;
  autoCapitalize?: "none" | "sentences" | "words" | "characters";
  multiline?: boolean;
  testID?: string;
  /** Texto fixo antes do valor (ex.: "R$"). */
  prefix?: string;
  /** Texto fixo depois do valor (ex.: "h"). */
  suffix?: string;
  maxLength?: number;
}) {
  const colors = useColors();
  const input = (
    <TextInput
      accessibilityLabel={label}
      testID={testID}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.mutedForeground}
      secureTextEntry={secureTextEntry}
      keyboardType={keyboardType}
      autoCapitalize={autoCapitalize}
      multiline={multiline}
      maxLength={maxLength}
      maxFontSizeMultiplier={1.5}
      style={[styles.input, multiline && styles.multiline, prefix || suffix ? styles.flex : undefined, { color: colors.foreground, backgroundColor: colors.card, borderColor: colors.input }]}
    />
  );
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.foreground }]}>{label}</Text>
      {prefix || suffix ? (
        <View style={styles.affixRow}>
          {prefix ? <Text style={[styles.affix, { color: colors.mutedForeground }]}>{prefix}</Text> : null}
          {input}
          {suffix ? <Text style={[styles.affix, { color: colors.mutedForeground }]}>{suffix}</Text> : null}
        </View>
      ) : input}
    </View>
  );
}

export function Card({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const colors = useColors();
  return <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }, style]}>{children}</View>;
}

export function Badge({ label, intent = "neutral" }: { label: string; intent?: "neutral" | "ok" | "warn" | "fail" }) {
  const colors = useColors();
  const backgroundColor = intent === "ok" ? colors.statusOk : intent === "warn" ? colors.statusWarn : intent === "fail" ? colors.statusFail : colors.muted;
  const color = intent === "ok" ? colors.statusOkForeground : intent === "warn" ? colors.statusWarnForeground : intent === "fail" ? colors.statusFailForeground : colors.foreground;
  return (
    <View accessibilityLabel={`Situação: ${label}`} style={[styles.badge, { backgroundColor }]}>
      <Text maxFontSizeMultiplier={1.3} style={[styles.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

export function OfflineBanner(): ReactNode {
  const colors = useColors();
  return (
    <View accessibilityRole="alert" accessibilityLabel="Sem conexão. As alterações ficam salvas neste aparelho." style={[styles.banner, { backgroundColor: colors.statusWarn }]}>
      <Text style={{ color: colors.statusWarnForeground }}>{TEXTOS.semConexao}</Text>
    </View>
  );
}

export function Message({ text, error = false, warn = false }: { text: string; error?: boolean; warn?: boolean }) {
  const colors = useColors();
  // Aviso que exige ação (warn): fundo âmbar, em vez do cinza discreto.
  if (warn) {
    return (
      <View accessibilityRole="alert" style={[styles.banner, { backgroundColor: colors.statusWarn }]}>
        <Text style={[styles.message, { color: colors.statusWarnForeground }]}>{text}</Text>
      </View>
    );
  }
  return <Text accessibilityRole={error ? "alert" : undefined} style={[styles.message, { color: error ? colors.destructive : colors.mutedForeground }]}>{text}</Text>;
}

/** Confirmação positiva e discreta de salvamento ("Salvo neste aparelho às 14:32"). */
export function SavedNote({ savedAt }: { savedAt?: Date }) {
  const colors = useColors();
  return <Text accessibilityLiveRegion="polite" testID="saved-note" style={[styles.message, { color: colors.mutedForeground }]}>{salvoLabel(savedAt)}</Text>;
}

/** Aviso de permissão: explica por que o app pede e, se o sistema não pergunta mais, leva aos ajustes. */
export function PermissionNotice({ text, showSettings }: { text: string; showSettings: boolean }) {
  return (
    <>
      <Message text={text} warn />
      {showSettings ? <Button label={OPEN_SETTINGS_LABEL} testID="open-settings" variant="secondary" onPress={() => void Linking.openSettings()} /> : null}
    </>
  );
}

export function Divider() {
  const colors = useColors();
  return <View style={[styles.divider, { backgroundColor: colors.border }]} />;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: tokens.spacing[4], gap: tokens.spacing[4], flexGrow: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: tokens.spacing[3], minHeight: 56 },
  title: { fontSize: tokens.typography.size24, lineHeight: 32, fontWeight: tokens.typography.semibold },
  subtitle: { fontSize: tokens.typography.size14, lineHeight: 21, marginTop: tokens.spacing[1] },
  button: { minHeight: 48, borderRadius: tokens.light.radius, borderWidth: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: tokens.spacing[4], paddingVertical: tokens.spacing[3] },
  buttonLarge: { minHeight: 72, paddingVertical: tokens.spacing[4] },
  buttonTextLarge: { fontSize: tokens.typography.size18, lineHeight: 26 },
  buttonText: { fontSize: tokens.typography.size16, lineHeight: 22, fontWeight: tokens.typography.semibold, textAlign: "center" },
  field: { gap: tokens.spacing[2] },
  label: { fontSize: tokens.typography.size14, fontWeight: tokens.typography.medium },
  input: { minHeight: 48, borderRadius: tokens.light.radius, borderWidth: 1, paddingHorizontal: tokens.spacing[3], paddingVertical: tokens.spacing[3], fontSize: tokens.typography.size16 },
  multiline: { minHeight: 96, textAlignVertical: "top" },
  card: { borderWidth: 1, borderRadius: tokens.light.radius, padding: tokens.spacing[4], gap: tokens.spacing[3] },
  badge: { borderRadius: tokens.light.radius, paddingHorizontal: tokens.spacing[2], paddingVertical: tokens.spacing[1], alignSelf: "flex-start" },
  badgeText: { fontSize: tokens.typography.size12, fontWeight: tokens.typography.semibold },
  banner: { padding: tokens.spacing[3], borderRadius: tokens.light.radius },
  message: { fontSize: tokens.typography.size14, lineHeight: 21 },
  affixRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing[2] },
  affix: { fontSize: tokens.typography.size16, fontWeight: tokens.typography.medium },
  divider: { height: 1, width: "100%" },
});
