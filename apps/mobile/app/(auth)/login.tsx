import { useRouter } from "expo-router";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from "react-native";

import { LoginError, loginErrorMessage } from "../../src/api/login-error";
import { login } from "../../src/api/session";
import { useAppStore } from "../../src/store/app";
import { ActionBar, BrandMark, Button, Field, Icon, Message, OfflineBanner, Screen } from "../../src/ui/components";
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
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.background }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
      <Screen
        style={{ justifyContent: "center" }}
        footer={(
          <ActionBar
            label="Entrar"
            testID="login-submit"
            icon="log-in-outline"
            onPress={() => void submit()}
            loading={loading}
            disabled={!online}
            secondary={(
              <>
                {error ? <Message text={error} error /> : null}
                {!online ? <Message text={TEXTOS.entreComInternet} warn /> : null}
              </>
            )}
          />
        )}
      >
        <View accessibilityLabel="Identidade visual HyperFleet" style={{ alignItems: "center", gap: tokens.spacing[2] }}>
          <BrandMark size={72} />
          <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: tokens.typography.size32, fontWeight: tokens.typography.semibold }}>HyperFleet</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size16, textAlign: "center" }}>Checklists da frota, mesmo sem sinal.</Text>
        </View>
        {!online ? <OfflineBanner /> : null}
        <View style={{ gap: tokens.spacing[1] }}>
          <Text style={{ color: colors.foreground, fontSize: tokens.typography.size24, fontWeight: tokens.typography.semibold }}>Entrar</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: tokens.typography.size14 }}>Use o e-mail e a senha que a sua empresa criou para você.</Text>
        </View>
        <Field label="E-mail" testID="login-email" value={email} onChangeText={setEmail} keyboardType="email-address" placeholder="voce@empresa.com.br" />
        <View style={{ gap: tokens.spacing[2] }}>
          <Text style={{ color: colors.foreground, fontSize: tokens.typography.size14, fontWeight: tokens.typography.medium }}>Senha</Text>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              borderWidth: 1,
              borderColor: colors.input,
              borderRadius: colors.radius,
              backgroundColor: colors.card,
            }}
          >
            <TextInput
              accessibilityLabel="Senha"
              testID="login-password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Sua senha"
              placeholderTextColor={colors.mutedForeground}
              maxFontSizeMultiplier={1.5}
              style={{ flex: 1, minHeight: 52, paddingHorizontal: tokens.spacing[3], fontSize: tokens.typography.size16, color: colors.foreground }}
            />
            <Pressable
              testID="login-toggle-password"
              accessibilityRole="button"
              accessibilityLabel={showPassword ? "Ocultar senha" : "Mostrar senha"}
              onPress={() => setShowPassword((current) => !current)}
              hitSlop={4}
              style={{ width: 52, minHeight: 52, alignItems: "center", justifyContent: "center" }}
            >
              <Icon name={showPassword ? "eye-off-outline" : "eye-outline"} size={22} color={colors.mutedForeground} />
            </Pressable>
          </View>
        </View>
        <Button label="Esqueci minha senha" testID="login-forgot" variant="ghost" onPress={() => setForgot((current) => !current)} />
        {forgot ? <Message text={TEXTOS.senhaEsquecida} /> : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
