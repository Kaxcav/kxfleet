import { Text, View } from "react-native";

import { Button, Field } from "../../../ui/components";
import { tokens, useColors } from "../../../ui/theme";
import { deriveAnswer, readAppointments, type AppointmentEntry } from "../answers";
import { AttentionExtras } from "./AttentionExtras";
import { baseAnswer, type ItemProps } from "./types";

/** os_appointment: cada apontamento é OK / Não OK; Não OK pede nota (config.note_required_on_nok). */
export function AppointmentItem(props: ItemProps) {
  const { item, sectionCode, answer, onChange } = props;
  const colors = useColors();
  const config = item.config ?? {};
  const configured = config.appointments ?? [];
  const configuredCodes = new Set(configured.map((entry) => entry.code));
  const value = readAppointments(answer);
  const dynamic = value.appointments.filter((entry) => !configuredCodes.has(entry.code));

  const commit = (appointments: AppointmentEntry[], description = value.description) => {
    const draft = baseAnswer(sectionCode, item, {
      valueJson: { appointments, ...(description !== undefined ? { description } : {}) },
    });
    onChange({ ...draft, answer: deriveAnswer(item, draft) });
  };

  const upsert = (entry: AppointmentEntry) => {
    const exists = value.appointments.some((candidate) => candidate.code === entry.code);
    commit(exists ? value.appointments.map((candidate) => (candidate.code === entry.code ? entry : candidate)) : [...value.appointments, entry]);
  };

  const addDynamic = () => {
    const next = dynamic.length + 1 + Math.max(0, ...dynamic.map((entry) => Number(/^dyn_(\d+)$/.exec(entry.code)?.[1] ?? 0)));
    commit([...value.appointments, { code: `dyn_${next}`, label: "", ok: true }]);
  };

  const row = (code: string, label: string, isDynamic: boolean) => {
    const entry = value.appointments.find((candidate) => candidate.code === code);
    const base = `appt-${sectionCode}-${item.code}-${code}`;
    return (
      <View key={code} style={{ gap: tokens.spacing[2], borderTopWidth: 1, borderTopColor: colors.border, paddingTop: tokens.spacing[2] }}>
        {isDynamic ? (
          <Field
            label="Apontamento adicionado"
            testID={`${base}-label`}
            value={entry?.label ?? ""}
            onChangeText={(text) => upsert({ ...(entry ?? { code, ok: true }), label: text })}
            autoCapitalize="sentences"
          />
        ) : (
          <Text style={{ color: colors.foreground, fontWeight: tokens.typography.medium }}>{label}</Text>
        )}
        <View style={{ flexDirection: "row", gap: tokens.spacing[2] }}>
          <Button
            label={`OK${entry?.ok === true ? " ✓" : ""}`}
            testID={`${base}-ok`}
            variant={entry?.ok === true ? "primary" : "secondary"}
            style={{ flex: 1 }}
            onPress={() => upsert({ code, ...(isDynamic ? { label: entry?.label ?? "" } : {}), ok: true })}
          />
          <Button
            label={`Não OK${entry?.ok === false ? " ✓" : ""}`}
            testID={`${base}-nok`}
            variant={entry?.ok === false ? "danger" : "secondary"}
            style={{ flex: 1 }}
            onPress={() => upsert({ code, ...(isDynamic ? { label: entry?.label ?? "" } : {}), ok: false, note: entry?.note ?? "" })}
          />
          {isDynamic ? (
            <Button
              label="Remover"
              testID={`${base}-remove`}
              variant="ghost"
              onPress={() => commit(value.appointments.filter((candidate) => candidate.code !== code))}
            />
          ) : null}
        </View>
        {entry?.ok === false ? (
          <Field
            label={config.note_required_on_nok ? "Descrição do apontamento (obrigatória)" : "Descrição do apontamento"}
            testID={`${base}-note`}
            value={entry.note ?? ""}
            onChangeText={(text) => upsert({ ...entry, note: text })}
            multiline
          />
        ) : null}
      </View>
    );
  };

  return (
    <>
      {configured.map((entry) => row(entry.code, entry.label, false))}
      {dynamic.map((entry) => row(entry.code, entry.label ?? "", true))}
      {config.allow_dynamic_appointments ? (
        <Button label="Adicionar apontamento" testID={`appt-${sectionCode}-${item.code}-add`} variant="secondary" onPress={addDynamic} />
      ) : null}
      {config.description_enabled ? (
        <Field
          label="Descrição geral"
          testID={`appt-${sectionCode}-${item.code}-description`}
          value={value.description ?? ""}
          onChangeText={(text) => commit(value.appointments, text)}
          multiline
        />
      ) : null}
      {answer && deriveAnswer(item, answer) === "nok" && item.photo_required_on_nok ? <AttentionExtras {...props} showNote={false} /> : null}
    </>
  );
}
