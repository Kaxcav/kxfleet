import { CameraView, useCameraPermissions } from "expo-camera";
import * as Location from "expo-location";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";
import { v7 as uuidv7 } from "uuid";

import { findVehicleByPlate, findVehicleByQr, listCurrentTemplates, saveDraft, searchVehicles } from "../../src/db/database";
import { vehicleQrReaderVisible } from "../../src/features/access/appAccess";
import { fillRoute } from "../../src/features/vistoria/entry";
import { hasHeader } from "../../src/features/vistoria/header";
import { posicaoAtualOuUltima } from "../../src/features/vistoria/posicao";
import { fontesDePosicaoDoAparelho } from "../../src/features/vistoria/posicaoExpo";
import { permissionCopy, type PermissionCopy } from "../../src/features/permissoes/mensagens";
import { vehicleKindError } from "../../src/features/vistoria/progresso";
import { canStartTemplate, planStart, type StartTemplate } from "../../src/features/vistoria/startRules";
import { synchronize } from "../../src/sync";
import { useAppStore } from "../../src/store/app";
import type { InspectionDraft, Vehicle } from "../../src/types";
import { ActionBar, Button, Card, Field, Header, ListItem, Message, PermissionNotice, Screen, StatusChip } from "../../src/ui/components";
import { TEXTOS, tipoDoAtivo } from "../../src/ui/textos";
import { tokens, useColors } from "../../src/ui/theme";

export default function VehicleScreen() {
  const router = useRouter();
  const colors = useColors();
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [plate, setPlate] = useState("");
  const [primary, setPrimary] = useState<Vehicle>();
  const [trailer, setTrailer] = useState<Vehicle>();
  const [trailerMode, setTrailerMode] = useState(false);
  const [results, setResults] = useState<Vehicle[]>([]);
  const [odometer, setOdometer] = useState("");
  const [starting, setStarting] = useState(false);
  const online = useAppStore((state) => state.online);
  const access = useAppStore((state) => state.access);
  // Mais de um formulário aplicável: o vistoriador escolhe em "Novo checklist".
  const [choices, setChoices] = useState<StartTemplate[]>();
  const [error, setError] = useState("");
  // Aviso da busca (placa inválida, veículo que não serve, não achado): aparece junto do campo de placa.
  const [plateError, setPlateError] = useState("");
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [permissionNote, setPermissionNote] = useState<PermissionCopy>();

  const select = (vehicle: Vehicle) => {
    const kindError = vehicleKindError(vehicle.kind, trailerMode);
    if (kindError) {
      setPlateError(kindError);
      return;
    }
    if (trailerMode) {
      setTrailer(vehicle);
      setTrailerMode(false);
    } else {
      setPrimary(vehicle);
      setOdometer(vehicle.odometer_km?.toString() ?? "");
    }
    setResults([]);
    setPlate("");
    setError("");
    setPlateError("");
    setNeedsRefresh(false);
  };

  // Dados do aparelho desatualizados: baixa de novo (placas e formulários) quando há internet.
  const refreshData = async () => {
    setRefreshing(true);
    try {
      await synchronize(online, true);
      setError("");
      setPlateError("");
      setNeedsRefresh(false);
    } catch {
      setError(TEXTOS.falhaAoEnviar);
    } finally {
      setRefreshing(false);
    }
  };

  const search = async () => {
    setError("");
    setPlateError("");
    setNeedsRefresh(false);
    const normalized = plate.trim().toUpperCase();
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(normalized)) {
      setPlateError("Digite a placa inteira, como ABC1D23.");
      return;
    }
    const vehicle = await findVehicleByPlate(normalized);
    if (vehicle) select(vehicle);
    else setResults(await searchVehicles(normalized, trailerMode ? "trailer" : undefined));
    if (!vehicle) {
      setPlateError(TEXTOS.placaNaoEncontrada);
      setNeedsRefresh(true);
    }
  };

  const scan = async ({ data }: { data: string }) => {
    setCameraOpen(false);
    const vehicle = await findVehicleByQr(data);
    if (vehicle) select(vehicle);
    else {
      setPlateError(TEXTOS.qrNaoEncontrado);
      setNeedsRefresh(true);
    }
  };

  const start = async () => {
    if (!primary) return;
    setStarting(true);
    setError("");
    try {
      const templates = await listCurrentTemplates();
      const plan = planStart(templates, trailer ? [primary, trailer] : [primary]);
      if (plan.kind === "none") {
        setNeedsRefresh(plan.reason === "no_templates");
        throw new Error(plan.reason === "no_templates"
          ? TEXTOS.semFormularioBaixado
          : TEXTOS.semFormularioParaOTipo);
      }
      if (plan.kind === "choose") {
        setChoices(plan.templates);
        return;
      }
      await begin(plan.template);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível iniciar o checklist. Tente de novo.");
    } finally {
      setStarting(false);
    }
  };

  const begin = async (template: StartTemplate) => {
    if (!primary) return;
    setStarting(true);
    setError("");
    try {
      const block = canStartTemplate(template.schema.settings, { online, now: new Date() });
      if (!block.allowed) throw new Error(block.message);
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setPermissionNote(permissionCopy("localizacao", { granted: false, canAskAgain: permission.canAskAgain }));
        return;
      }
      setPermissionNote(undefined);
      const position = await posicaoAtualOuUltima(fontesDePosicaoDoAparelho);
      const now = new Date().toISOString();
      const draft: InspectionDraft = {
        id: uuidv7(),
        templateVersionId: template.id,
        templateName: template.name,
        schema: template.schema,
        vehicles: trailer ? [primary, trailer] : [primary],
        startedAt: now,
        geoStart: { lat: position.coords.latitude, lng: position.coords.longitude },
        odometerKm: odometer.trim() ? Number(odometer) : null,
        answers: {},
        photos: [],
        status: "in_progress",
        updatedAt: now,
      };
      if (draft.odometerKm !== null && (!Number.isInteger(draft.odometerKm) || draft.odometerKm < 0)) {
        throw new Error("O odômetro deve ser um número inteiro positivo.");
      }
      await saveDraft(draft);
      router.replace(hasHeader(draft.schema)
        ? { pathname: "/vistoria/[id]/cabecalho", params: { id: draft.id } }
        : fillRoute(draft, access));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível iniciar o checklist. Tente de novo.");
    } finally {
      setStarting(false);
    }
  };

  if (choices) {
    const now = new Date();
    return (
      <Screen footer={<ActionBar><Button label={TEXTOS.voltar} variant="secondary" icon="arrow-back" onPress={() => { setChoices(undefined); setError(""); setPermissionNote(undefined); }} /></ActionBar>}>
        <Header title="Escolha o formulário" subtitle={primary?.plate ?? ""} />
        {starting ? <Message text="Iniciando… pedindo a localização e esperando o GPS." /> : null}
        {choices.map((template) => {
          const block = canStartTemplate(template.schema.settings, { online, now });
          return (
            <Card key={template.id}>
              <Button label={template.name} testID={`template-${template.id}`} variant="secondary" icon="document-text-outline" disabled={!block.allowed} loading={starting} onPress={() => void begin(template)} />
              {template.schema.settings?.description ? <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size14 }}>{template.schema.settings.description}</Text> : null}
              {!block.allowed ? <Message text={block.message} error /> : null}
            </Card>
          );
        })}
        {permissionNote ? <PermissionNotice text={permissionNote.denied} showSettings={permissionNote.showSettings} /> : null}
        {error ? <Message text={error} error /> : null}
      </Screen>
    );
  }

  if (cameraOpen && vehicleQrReaderVisible(access)) {
    return (
      <Screen scroll={false} footer={<ActionBar><Button label="Cancelar leitura" variant="secondary" icon="close" onPress={() => setCameraOpen(false)} /></ActionBar>}>
        <Header title="Escanear QR do veículo" subtitle="Aponte para o código impresso no veículo." />
        <CameraView
          accessibilityLabel="Câmera para leitura do QR do veículo"
          testID="qr-camera"
          style={{ flex: 1, minHeight: 320, borderRadius: tokens.light.radius }}
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={(event) => void scan(event)}
        />
      </Screen>
    );
  }

  const qrVisible = vehicleQrReaderVisible(access);
  const footer = (
    <ActionBar
      label={starting ? "Iniciando…" : TEXTOS.iniciarChecklist}
      icon="play"
      testID="confirm-vehicle"
      onPress={() => void start()}
      loading={starting}
      disabled={!primary}
      secondary={
        starting
          ? <Message text="Iniciando… pedindo a localização e esperando o GPS." />
          : !primary
            ? <Message text="Escolha um veículo para começar." />
            : undefined
      }
    />
  );

  return (
    <Screen footer={footer}>
      <Header title={trailerMode ? "Adicionar carreta" : "Identificar veículo"} subtitle={qrVisible ? "Leia o QR do veículo ou digite a placa." : "Digite a placa do veículo."} />
      {qrVisible ? (
        <Button
          label="Ler QR do veículo"
          testID="open-qr"
          large
          icon="qr-code-outline"
          onPress={() => {
            if (!permission?.granted) {
              void requestPermission().then((result) => {
                if (result.granted) {
                  setPermissionNote(undefined);
                  setCameraOpen(true);
                } else {
                  setPermissionNote(permissionCopy("camera_codigo", { granted: false, canAskAgain: result.canAskAgain }));
                }
              });
            } else setCameraOpen(true);
          }}
        />
      ) : null}
      {qrVisible && !permission?.granted && !permissionNote ? <Message text={permissionCopy("camera_codigo").why} /> : null}
      {permissionNote ? <PermissionNotice text={permissionNote.denied} showSettings={permissionNote.showSettings} /> : null}
      <Card>
        <Field
          label={trailerMode ? "Placa da carreta" : "Placa"}
          testID="plate-input"
          value={plate}
          onChangeText={(value) => { setPlate(value.toUpperCase()); if (plateError) setPlateError(""); }}
          autoCapitalize="characters"
          placeholder="ABC1D23"
          maxLength={7}
          error={plateError || undefined}
        />
        {needsRefresh ? <Button label={TEXTOS.atualizarDados} testID="refresh-data" variant="secondary" icon="refresh" onPress={() => void refreshData()} loading={refreshing} disabled={!online} /> : null}
        <Button label={trailerMode ? "Buscar carreta" : "Buscar placa"} testID="plate-search" variant="secondary" icon="search" onPress={() => void search()} />
        {results.map((vehicle) => (
          <ListItem
            key={vehicle.id}
            icon="car-outline"
            title={vehicle.plate}
            tabularTitle
            subtitle={tipoDoAtivo(vehicle.kind)}
            onPress={() => select(vehicle)}
          />
        ))}
      </Card>
      {primary ? (
        <Card testID="vehicle-card">
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: tokens.spacing[2] }}>
            <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size24, fontWeight: tokens.typography.semibold, fontVariant: ["tabular-nums"] }}>{primary.plate}</Text>
            <StatusChip status="ok" label="Veículo escolhido" />
          </View>
          <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size16 }}>{[primary.brand, primary.model ?? tipoDoAtivo(primary.kind)].filter(Boolean).join(" ")} · {tipoDoAtivo(primary.kind)}</Text>
          <Field label="Odômetro (km)" testID="odometer-input" value={odometer} onChangeText={setOdometer} keyboardType="number-pad" placeholder="Ex.: 412880" />
          {trailer ? <ListItem icon="link-outline" title={trailer.plate} tabularTitle subtitle="Carreta" /> : null}
          <Button label={trailer ? "Trocar carreta" : "Adicionar carreta (opcional)"} testID="add-trailer" variant="secondary" icon="add" onPress={() => { setTrailerMode(true); setError(""); setPlateError(""); }} />
        </Card>
      ) : null}
      {error ? <Message text={error} warn={needsRefresh} error={!needsRefresh} /> : null}
    </Screen>
  );
}
