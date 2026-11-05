import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";

import { login } from "../../src/api/session";
import { useAppStore } from "../../src/store/app";
import { Button, Field, Header, Message, OfflineBanner, Screen } from "../../src/ui/components";
import { tokens, useColors } from "../../src/ui/theme";

export default function LoginScreen() {
  const router = useRouter();
  const colors = useColors();
  const online = useAppStore((state) => state.online);
  const setAuth = useAppStore((state) => state.setAuth);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    setError("");
    if (!email.includes("@") || password.length === 0) {
      setError("Informe seu e-mail e sua senha.");
      return;
    }
    setLoading(true);
    try {
      const session = await login(email, password);
      setAuth("pin", session);
      router.replace("/(auth)/pin");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Não foi possível entrar.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen style={{ justifyContent: "center" }}>
      <View accessibilityLabel="Identidade visual kxfleet" style={{ gap: tokens.spacing[2] }}>
        <Text accessibilityRole="header" style={{ color: colors.primary, fontSize: tokens.typography.size32, fontWeight: tokens.typography.semibold }}>kxfleet</Text>
        <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size16 }}>Vistorias de frota, mesmo sem sinal.</Text>
      </View>
      {!online ? <OfflineBanner /> : null}
      <Header title="Entrar" subtitle="Use a conta fornecida pela sua operação." />
      <Field label="E-mail" testID="login-email" value={email} onChangeText={setEmail} keyboardType="email-address" placeholder="voce@empresa.com.br" />
      <Field label="Senha" testID="login-password" value={password} onChangeText={setPassword} secureTextEntry placeholder="Sua senha" />
      {error ? <Message text={error} error /> : null}
      <Button label="Entrar" testID="login-submit" onPress={() => void submit()} loading={loading} disabled={!online} />
    </Screen>
  );
}
