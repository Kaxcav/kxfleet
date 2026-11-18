import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";

import { listVehicles } from "../../../db/database";
import type { Vehicle } from "../../../types";
import { Field } from "../../../ui/components";
import { tokens, useColors } from "../../../ui/theme";
import { filterPlates, findVehicleByPlateInput, plateLabel } from "../plates";
import { baseAnswer, type ItemProps } from "./types";

const MAX_SUGGESTIONS = 8;

/**
 * select_plate ("Selecionar Placa"): lista pesquisável dos veículos da referência local (placa e frota).
 * Tocar numa linha grava a placa em value_text; digitar livremente (placa fora da lista) continua possível.
 */
export function PlateItem({ item, sectionCode, answer, onChange, question }: ItemProps) {
  const colors = useColors();
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const value = answer?.valueText ?? "";

  useEffect(() => {
    let active = true;
    // Sem sessão/banco (ex.: tela aberta fora do escopo), a lista fica vazia e a digitação livre segue valendo.
    // listVehicles é assíncrona: qualquer falha (inclusive banco indisponível) chega como
    // rejeição e cai no segundo argumento, deixando a lista vazia.
    void listVehicles().then((list) => {
      if (active) setVehicles(list);
    }, () => undefined);
    return () => {
      active = false;
    };
  }, []);

  const exact = findVehicleByPlateInput(vehicles, value);
  const suggestions = useMemo(() => (exact ? [] : filterPlates(vehicles, value, MAX_SUGGESTIONS)), [vehicles, value, exact]);
  const set = (valueText: string) => onChange(baseAnswer(sectionCode, item, { valueText }));

  return (
    <>
      <Field
        label="Placa"
        testID={`value-${sectionCode}-${item.code}`}
        value={value}
        onChangeText={(text) => set(text.toUpperCase())}
        placeholder={question ? "Pesquisar placa ou frota" : undefined}
        autoCapitalize="characters"
        maxLength={item.config?.max_length}
      />
      {suggestions.length > 0 ? (
        <View accessibilityLabel="Placas dos veículos" style={{ gap: tokens.spacing[1] }}>
          {suggestions.map((vehicle) => (
            <Pressable
              key={vehicle.id}
              accessibilityRole="button"
              accessibilityLabel={`Placa ${plateLabel(vehicle)}`}
              testID={`plate-${sectionCode}-${item.code}-${vehicle.plate}`}
              onPress={() => set(vehicle.plate)}
              style={{ borderWidth: 1, borderColor: colors.border, borderRadius: tokens.light.radius, backgroundColor: colors.secondary, padding: tokens.spacing[3] }}
            >
              <Text style={{ color: colors.foreground, fontSize: tokens.typography.size16 }}>{plateLabel(vehicle)}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </>
  );
}
