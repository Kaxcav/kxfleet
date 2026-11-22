import type { PropsWithChildren, ReactNode } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";

import { OPEN_SETTINGS_LABEL } from "../features/permissoes/mensagens";
import { BrandMark, type BrandMarkProps } from "./brand";
import { Icon, type IconName, type IconProps } from "./icons";
import { salvoLabel, TEXTOS } from "./textos";
import { tokens, useColors } from "./theme";
import {
  computeProgress,
  draftStatusTone,
  resolveButtonSpec,
  resolveStatusChipSpec,
  type ButtonVariant,
  type StatusChipTone,
} from "./variants";

export {
  BrandMark,
  draftStatusTone,
  Icon,
  type BrandMarkProps,
  type ButtonVariant,
  type IconName,
  type IconProps,
  type StatusChipTone,
};

/** Todas as bordas protegidas: telas fora das abas (entrada, PIN, vistoria). */
const ALL_EDGES: readonly Edge[] = ["top", "right", "bottom", "left"];
/** Telas dentro das abas: a barra de abas já fica acima da barra de gestos do Android. */
export const TAB_SCREEN_EDGES: readonly Edge[] = ["top", "right", "left"];

export function Screen({
  children,
  scroll = true,
  footer,
  testID,
  style,
  edges = ALL_EDGES,
}: PropsWithChildren<{
  scroll?: boolean;
  /** Rodapé fixo da tela (ex.: `ActionBar`), mantido fora da área de rolagem. */
  footer?: ReactNode;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  /**
   * Bordas que recebem a margem de segurança. O app desenha de ponta a ponta no Android: sem isto o
   * relógio cobre o título e a barra de gestos cobre o rodapé. O `SafeAreaView` do React Native só
   * funciona no iPhone; este, de `react-native-safe-area-context`, funciona nos dois.
   */
  edges?: readonly Edge[];
}>) {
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
  return (
    <SafeAreaView testID={testID} edges={edges} style={[styles.flex, { backgroundColor: colors.background }]}>
      {content}
      {footer}
    </SafeAreaView>
  );
}

export function Header({
  title,
  subtitle,
  eyebrow,
  leading,
  action,
}: {
  title: string;
  subtitle?: string;
  /** Linha discreta acima do título (ex.: nome da empresa no Início). */
  eyebrow?: string;
  /** Elemento à esquerda do título (ex.: `BrandMark` ou botão voltar). */
  leading?: ReactNode;
  action?: ReactNode;
}) {
  const colors = useColors();
  return (
    <View style={styles.header}>
      {leading}
      <View style={styles.flex}>
        {eyebrow ? <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>{eyebrow}</Text> : null}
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
  large = false,
  icon,
  iconRight,
  disabled = false,
  loading = false,
  accessibilityLabel,
  testID,
  style,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  /** Botão grande (ação principal da tela). */
  large?: boolean;
  /** Ícone opcional à esquerda do rótulo. */
  icon?: IconName;
  /** Ícone opcional à direita do rótulo. */
  iconRight?: IconName;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const spec = resolveButtonSpec(colors, variant, large);
  const resolvedLabel = accessibilityLabel ?? label;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={resolvedLabel}
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      testID={testID}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          minHeight: spec.minHeight,
          borderRadius: colors.radius,
          borderWidth: spec.borderWidth,
          borderColor: spec.borderColor,
          backgroundColor: pressed ? spec.pressedBackgroundColor : spec.backgroundColor,
          opacity: disabled ? 0.5 : pressed && variant !== "ghost" && variant !== "secondary" ? 0.88 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator accessibilityLabel={`${resolvedLabel}: carregando`} color={spec.foregroundColor} />
      ) : (
        <View style={styles.buttonRow}>
          {icon ? <Icon name={icon} size={20} color={spec.foregroundColor} /> : null}
          <Text
            maxFontSizeMultiplier={1.4}
            style={[
              styles.buttonText,
              large ? styles.buttonTextLarge : undefined,
              { color: spec.foregroundColor },
            ]}
          >
            {label}
          </Text>
          {iconRight ? <Icon name={iconRight} size={20} color={spec.foregroundColor} /> : null}
        </View>
      )}
    </Pressable>
  );
}

const NUMERIC_KEYBOARDS: ReadonlySet<KeyboardTypeOptions> = new Set([
  "numeric",
  "number-pad",
  "decimal-pad",
  "phone-pad",
]);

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
  error,
  hint,
  tabularNums,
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
  /** Mensagem de erro exibida logo abaixo do campo, com instrução do que fazer. */
  error?: string;
  /** Texto curto de apoio quando não há erro. */
  hint?: string;
  /** Usa algarismos de mesma largura (placa, odômetro, valores). */
  tabularNums?: boolean;
}) {
  const colors = useColors();
  const useTabular = tabularNums ?? (NUMERIC_KEYBOARDS.has(keyboardType) || autoCapitalize === "characters");
  const borderColor = error ? colors.destructive : colors.input;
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
      style={[
        styles.input,
        multiline ? styles.multiline : undefined,
        useTabular ? styles.tabularNums : undefined,
        prefix || suffix ? styles.flex : undefined,
        {
          color: colors.foreground,
          backgroundColor: colors.card,
          borderColor,
          borderRadius: colors.radius,
        },
      ]}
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
      {error ? (
        <View accessibilityRole="alert" style={styles.inlineAlert}>
          <Icon name="alert-circle-outline" size={16} color={colors.destructive} />
          <Text style={[styles.fieldNote, styles.flex, { color: colors.destructive }]}>{error}</Text>
        </View>
      ) : hint ? (
        <Text style={[styles.fieldNote, { color: colors.mutedForeground }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function Card({
  children,
  testID,
  style,
}: PropsWithChildren<{ testID?: string; style?: StyleProp<ViewStyle> }>) {
  const colors = useColors();
  return (
    <View
      testID={testID}
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export interface StatusChipProps {
  status: StatusChipTone;
  /** Rótulo exibido ao lado do ícone; quando omitido, usa o rótulo padrão da situação. */
  label?: string;
  icon?: IconName;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Etiqueta de situação com cor + ícone + texto (nunca só cor). */
export function StatusChip({ status, label, icon, testID, style }: StatusChipProps) {
  const colors = useColors();
  const spec = resolveStatusChipSpec(colors, status);
  const text = label ?? spec.defaultLabel;
  return (
    <View
      testID={testID}
      accessibilityLabel={`Situação: ${text}`}
      style={[
        styles.chip,
        {
          backgroundColor: spec.backgroundColor,
          borderColor: spec.borderColor,
          borderRadius: colors.radius,
        },
        style,
      ]}
    >
      <Icon name={icon ?? spec.icon} size={14} color={spec.foregroundColor} />
      <Text maxFontSizeMultiplier={1.3} style={[styles.badgeText, { color: spec.foregroundColor }]}>{text}</Text>
    </View>
  );
}

export function Badge({
  label,
  intent = "neutral",
}: {
  label: string;
  intent?: "neutral" | "ok" | "warn" | "fail" | "critical";
}) {
  return <StatusChip status={intent} label={label} />;
}

export interface SectionProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children?: ReactNode;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Cabeçalho e agrupador de bloco (título 18 semibold). */
export function Section({ title, subtitle, action, children, testID, style }: SectionProps) {
  const colors = useColors();
  return (
    <View testID={testID} style={[styles.section, style]}>
      <View style={styles.sectionHeader}>
        <View style={styles.flex}>
          <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
          {subtitle ? <Text style={[styles.sectionSubtitle, { color: colors.mutedForeground }]}>{subtitle}</Text> : null}
        </View>
        {action}
      </View>
      {children}
    </View>
  );
}

export interface ActionBarProps {
  /** Rótulo da ação principal no rodapé fixo (altura 56, na cor da empresa). */
  label?: string;
  onPress?: () => void;
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  disabled?: boolean;
  testID?: string;
  /** Ações secundárias ou notas discretas exibidas acima da ação principal. */
  secondary?: ReactNode;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Rodapé fixo com uma ação principal grande (56 dp) na cor da empresa e ações secundárias discretas acima. */
export function ActionBar({
  label,
  onPress,
  icon,
  iconRight,
  loading = false,
  disabled = false,
  testID,
  secondary,
  children,
  style,
}: ActionBarProps) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.actionBar,
        { backgroundColor: colors.card, borderTopColor: colors.border },
        style,
      ]}
    >
      {secondary}
      {children}
      {label && onPress ? (
        <Button
          label={label}
          onPress={onPress}
          variant="primary"
          large
          icon={icon}
          iconRight={iconRight}
          loading={loading}
          disabled={disabled}
          testID={testID}
        />
      ) : null}
    </View>
  );
}

export interface ProgressBarProps {
  /** Passo atual (1..total), ex.: 2 para "Parte 2 de 5". */
  current?: number;
  /** Total de passos, ex.: 5 para "Parte 2 de 5". */
  total?: number;
  /** Percentual direto (0 a 100), usado quando `current`/`total` não são informados. */
  percent?: number;
  /** Texto explícito acima da barra (substitui "Parte X de Y"). */
  label?: string;
  /** Prefixo usado com `current` e `total` (padrão: "Seção"). */
  unitLabel?: string;
  showPercent?: boolean;
  testID?: string;
  progressTextTestID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Barra de progresso com identificação clara da posição ("Parte 2 de 5"). */
export function ProgressBar({
  current,
  total,
  percent,
  label,
  unitLabel,
  showPercent = false,
  testID,
  progressTextTestID,
  style,
}: ProgressBarProps) {
  const colors = useColors();
  const computed = computeProgress({ current, total, percent, label, unitLabel });
  return (
    <View testID={testID} style={[styles.progressWrap, style]}>
      <View style={styles.progressHeader}>
        <Text style={[styles.progressLabel, { color: colors.foreground }]}>{computed.label}</Text>
        {showPercent ? (
          <Text testID={progressTextTestID} style={[styles.progressPercent, { color: colors.mutedForeground }]}>
            {`${computed.percent}%`}
          </Text>
        ) : null}
      </View>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={`${computed.label}, ${computed.percent}%`}
        accessibilityValue={{ min: 0, max: 100, now: computed.percent }}
        style={[styles.progressTrack, { backgroundColor: colors.muted, borderRadius: colors.radius }]}
      >
        <View
          style={[
            styles.progressFill,
            {
              width: `${computed.percent}%`,
              backgroundColor: colors.primary,
              borderRadius: colors.radius,
            },
          ]}
        />
      </View>
    </View>
  );
}

export interface ListItemProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  leading?: ReactNode;
  status?: StatusChipTone;
  statusLabel?: string;
  trailing?: ReactNode;
  chevron?: boolean;
  /** Usa algarismos de mesma largura no título (ex.: placas e quilometragem). */
  tabularTitle?: boolean;
  onPress?: () => void;
  disabled?: boolean;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Linha limpa de lista com ícone à esquerda, título + apoio ao centro e situação à direita. */
export function ListItem({
  title,
  subtitle,
  icon,
  leading,
  status,
  statusLabel,
  trailing,
  chevron,
  tabularTitle = false,
  onPress,
  disabled = false,
  accessibilityLabel,
  testID,
  style,
}: ListItemProps) {
  const colors = useColors();
  const showChevron = chevron ?? (Boolean(onPress) && !trailing && !status);
  const resolvedA11y = accessibilityLabel
    ?? [title, subtitle, status ? `situação: ${statusLabel ?? resolveStatusChipSpec(colors, status).defaultLabel}` : undefined]
      .filter(Boolean)
      .join(", ");

  const inner = (
    <>
      {leading ?? (icon ? (
        <View style={[styles.listIconBox, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}>
          <Icon name={icon} size={20} color={colors.secondaryForeground} />
        </View>
      ) : null)}
      <View style={styles.flex}>
        <Text
          style={[
            styles.listTitle,
            tabularTitle ? styles.tabularNums : undefined,
            { color: colors.foreground },
          ]}
          numberOfLines={1}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.listSubtitle, { color: colors.mutedForeground }]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {trailing ?? (status ? <StatusChip status={status} label={statusLabel} /> : null)}
      {showChevron ? <Icon name="chevron-forward" size={18} color={colors.mutedForeground} /> : null}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={resolvedA11y}
        accessibilityState={{ disabled }}
        disabled={disabled}
        testID={testID}
        onPress={onPress}
        style={({ pressed }) => [
          styles.listItem,
          {
            backgroundColor: pressed ? colors.accent : colors.card,
            borderColor: colors.border,
            borderRadius: colors.radius,
            opacity: disabled ? 0.5 : 1,
          },
          style,
        ]}
      >
        {inner}
      </Pressable>
    );
  }

  return (
    <View
      testID={testID}
      accessibilityLabel={resolvedA11y}
      style={[
        styles.listItem,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
        style,
      ]}
    >
      {inner}
    </View>
  );
}

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
  actionTestID?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Estado vazio instrutivo que explica o próximo passo ao motorista/vistoriador. */
export function EmptyState({
  title,
  description,
  icon = "clipboard-outline",
  actionLabel,
  onAction,
  actionTestID,
  testID,
  style,
}: EmptyStateProps) {
  const colors = useColors();
  return (
    <View
      testID={testID}
      style={[
        styles.emptyState,
        { backgroundColor: colors.card, borderColor: colors.border, borderRadius: colors.radius },
        style,
      ]}
    >
      <View style={[styles.emptyIconBox, { backgroundColor: colors.secondary, borderRadius: colors.radius }]}>
        <Icon name={icon} size={24} color={colors.mutedForeground} />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{title}</Text>
      {description ? <Text style={[styles.emptyDescription, { color: colors.mutedForeground }]}>{description}</Text> : null}
      {actionLabel && onAction ? (
        <Button label={actionLabel} onPress={onAction} variant="secondary" testID={actionTestID} />
      ) : null}
    </View>
  );
}

export function OfflineBanner(): ReactNode {
  const colors = useColors();
  return (
    <View
      accessibilityRole="alert"
      accessibilityLabel="Sem conexão. As alterações ficam salvas neste aparelho."
      style={[styles.banner, styles.bannerRow, { backgroundColor: colors.statusWarn, borderRadius: colors.radius }]}
    >
      <Icon name="cloud-offline-outline" size={18} color={colors.statusWarnForeground} />
      <Text style={[styles.bannerText, styles.flex, { color: colors.statusWarnForeground }]}>{TEXTOS.semConexao}</Text>
    </View>
  );
}

export function Message({ text, error = false, warn = false }: { text: string; error?: boolean; warn?: boolean }) {
  const colors = useColors();
  // Aviso que exige ação (warn): fundo âmbar com ícone, em vez de depender só da cor.
  if (warn) {
    return (
      <View
        accessibilityRole="alert"
        style={[styles.banner, styles.bannerRow, { backgroundColor: colors.statusWarn, borderRadius: colors.radius }]}
      >
        <Icon name="warning-outline" size={18} color={colors.statusWarnForeground} />
        <Text style={[styles.message, styles.flex, { color: colors.statusWarnForeground }]}>{text}</Text>
      </View>
    );
  }
  if (error) {
    return (
      <View accessibilityRole="alert" style={styles.inlineAlert}>
        <Icon name="alert-circle-outline" size={18} color={colors.destructive} />
        <Text style={[styles.message, styles.flex, { color: colors.destructive }]}>{text}</Text>
      </View>
    );
  }
  return <Text style={[styles.message, { color: colors.mutedForeground }]}>{text}</Text>;
}

/** Confirmação positiva e discreta de salvamento ("Salvo neste aparelho às 14:32"). */
export function SavedNote({ savedAt }: { savedAt?: Date }) {
  const colors = useColors();
  return (
    <Text accessibilityLiveRegion="polite" testID="saved-note" style={[styles.message, { color: colors.mutedForeground }]}>
      {salvoLabel(savedAt)}
    </Text>
  );
}

/** Aviso de permissão: explica por que o app pede e, se o sistema não pergunta mais, leva aos ajustes. */
export function PermissionNotice({ text, showSettings }: { text: string; showSettings: boolean }) {
  return (
    <>
      <Message text={text} warn />
      {showSettings ? (
        <Button
          label={OPEN_SETTINGS_LABEL}
          testID="open-settings"
          variant="secondary"
          icon="settings-outline"
          onPress={() => void Linking.openSettings()}
        />
      ) : null}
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
  eyebrow: { fontSize: tokens.typography.size14, lineHeight: 20, fontWeight: tokens.typography.medium, marginBottom: 2 },
  title: { fontSize: tokens.typography.size24, lineHeight: 32, fontWeight: tokens.typography.semibold },
  subtitle: { fontSize: tokens.typography.size14, lineHeight: 21, marginTop: tokens.spacing[1] },
  button: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: tokens.spacing[4],
    paddingVertical: tokens.spacing[3],
  },
  buttonRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: tokens.spacing[2] },
  buttonTextLarge: { fontSize: tokens.typography.size18, lineHeight: 24 },
  buttonText: { fontSize: tokens.typography.size16, lineHeight: 22, fontWeight: tokens.typography.semibold, textAlign: "center" },
  field: { gap: tokens.spacing[2] },
  label: { fontSize: tokens.typography.size14, lineHeight: 20, fontWeight: tokens.typography.medium },
  input: {
    minHeight: 48,
    borderWidth: 1,
    paddingHorizontal: tokens.spacing[3],
    paddingVertical: tokens.spacing[3],
    fontSize: tokens.typography.size16,
  },
  multiline: { minHeight: 96, textAlignVertical: "top" },
  tabularNums: { fontVariant: ["tabular-nums"] },
  fieldNote: { fontSize: tokens.typography.size14, lineHeight: 20 },
  inlineAlert: { flexDirection: "row", alignItems: "center", gap: tokens.spacing[2] },
  card: { borderWidth: 1, padding: tokens.spacing[4], gap: tokens.spacing[3] },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing[1],
    borderWidth: 1,
    paddingHorizontal: tokens.spacing[2],
    paddingVertical: tokens.spacing[1],
    alignSelf: "flex-start",
  },
  badgeText: { fontSize: tokens.typography.size12, lineHeight: 16, fontWeight: tokens.typography.semibold },
  section: { gap: tokens.spacing[3] },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: tokens.spacing[2] },
  sectionTitle: { fontSize: tokens.typography.size18, lineHeight: 24, fontWeight: tokens.typography.semibold },
  sectionSubtitle: { fontSize: tokens.typography.size14, lineHeight: 20, marginTop: 2 },
  actionBar: {
    borderTopWidth: 1,
    paddingHorizontal: tokens.spacing[4],
    paddingVertical: tokens.spacing[3],
    gap: tokens.spacing[2],
  },
  progressWrap: { gap: tokens.spacing[2] },
  progressHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: tokens.spacing[2] },
  progressLabel: { fontSize: tokens.typography.size14, lineHeight: 20, fontWeight: tokens.typography.semibold },
  progressPercent: { fontSize: tokens.typography.size14, lineHeight: 20, fontWeight: tokens.typography.semibold, fontVariant: ["tabular-nums"] },
  progressTrack: { height: 8, width: "100%", overflow: "hidden" },
  progressFill: { height: 8 },
  listItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: tokens.spacing[3],
    minHeight: 56,
    borderWidth: 1,
    paddingHorizontal: tokens.spacing[4],
    paddingVertical: tokens.spacing[3],
  },
  listIconBox: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  listTitle: { fontSize: tokens.typography.size16, lineHeight: 22, fontWeight: tokens.typography.semibold },
  listSubtitle: { fontSize: tokens.typography.size14, lineHeight: 20, marginTop: 2 },
  emptyState: {
    borderWidth: 1,
    padding: tokens.spacing[6],
    gap: tokens.spacing[3],
    alignItems: "flex-start",
  },
  emptyIconBox: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  emptyTitle: { fontSize: tokens.typography.size16, lineHeight: 22, fontWeight: tokens.typography.semibold },
  emptyDescription: { fontSize: tokens.typography.size14, lineHeight: 21 },
  banner: { padding: tokens.spacing[3] },
  bannerRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing[2] },
  bannerText: { fontSize: tokens.typography.size14, lineHeight: 20, fontWeight: tokens.typography.medium },
  message: { fontSize: tokens.typography.size14, lineHeight: 21 },
  affixRow: { flexDirection: "row", alignItems: "center", gap: tokens.spacing[2] },
  affix: { fontSize: tokens.typography.size16, fontWeight: tokens.typography.medium },
  divider: { height: 1, width: "100%" },
});
