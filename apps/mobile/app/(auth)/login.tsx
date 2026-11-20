import { useRouter } from "expo-router";
import { useState } from "react";
import { Text, View } from "react-native";

import { LoginError, loginErrorMessage } from "../../src/api/login-error";
import { login } from "../../src/api/session";
import { useAppStore } from "../../src/store/app";
import { Button, Field, Header, Message, OfflineBanner, Screen } from "../../src/ui/components";
import { TEXTOS } from "../../src/ui/textos";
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
  const [showPassword, setShowPassword] = useState(false);
  const [forgot, setForgot] = useState(false);

  const submit = async () => {
    setError("");
    if (!email.includes("@") || password.length === 0) {
      setError("Informe seu e-mail e sua senha.");
      return;
    }
    setLoading(true);
    try {
      const session = await login(email, password);
      try {
        setAuth("pin", session);
        router.replace("/(auth)/pin");
      } catch (navigationError) {
        throw new LoginError("abrir", navigationError instanceof Error ? navigationError.message : String(navigationError));
      }
    } catch (failure) {
      // Diz em que etapa parou: senha errada fala de senha; falha depois da senha diz a etapa e o motivo.
      setError(loginErrorMessage(failure));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen style={{ justifyContent: "center" }}>
      <View accessibilityLabel="Identidade visual HyperFleet" style={{ gap: tokens.spacing[2] }}>
        <Text accessibilityRole="header" style={{ color: colors.primary, fontSize: tokens.typography.size32, fontWeight: tokens.typography.semibold }}>HyperFleet</Text>
        <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size16 }}>Checklists da frota, mesmo sem sinal.</Text>
      </View>
      {!online ? <OfflineBanner /> : null}
      <Header title="Entrar" subtitle="Entre com o e-mail e a senha que a sua empresa criou para você." />
      <Field label="E-mail" testID="login-email" value={email} onChangeText={setEmail} keyboardType="email-address" placeholder="voce@empresa.com.br" />
      <Field label="Senha" testID="login-password" value={password} onChangeText={setPassword} secureTextEntry={!showPassword} placeholder="Sua senha" />
      <Button label={showPassword ? "Ocultar senha" : "Mostrar senha"} testID="login-toggle-password" variant="ghost" onPress={() => setShowPassword((current) => !current)} />
      {error ? <Message text={error} error /> : null}
      <Button label="Entrar" testID="login-submit" onPress={() => void submit()} loading={loading} disabled={!online} />
      {!online ? <Message text={TEXTOS.entreComInternet} /> : null}
      <Button label="Esqueci minha senha" testID="login-forgot" variant="ghost" onPress={() => setForgot((current) => !current)} />
      {forgot ? <Message text={TEXTOS.senhaEsquecida} /> : null}
    </Screen>
  );
}
