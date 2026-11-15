import Constants from "expo-constants";
import createClient from "openapi-fetch";
import { Platform } from "react-native";

import type { ApiPaths } from "../types";
import { sessionTokens } from "./token-provider";

const configured = Constants.expoConfig?.extra?.apiUrl ?? process.env.EXPO_PUBLIC_API_URL;
export const API_URL = typeof configured === "string" ? configured.replace(/\/$/, "") : "";
export const API_BASE_URL = API_URL ? `${API_URL}/v1` : "";

export function requireApiUrl(): string {
  if (!API_BASE_URL) {
    throw new Error("Configure EXPO_PUBLIC_API_URL para conectar o app à API.");
  }
  return API_BASE_URL;
}

export const api = createClient<ApiPaths>({ baseUrl: API_BASE_URL });
const requestClones = new WeakMap<Request, Request>();

api.use({
  async onRequest({ request }) {
    const authEndpoint = request.url.includes("/auth/login") || request.url.includes("/auth/refresh");
    const session = authEndpoint ? sessionTokens.getSession() : await sessionTokens.validSession();
    if (session?.accessToken && !authEndpoint) {
      request.headers.set("Authorization", `Bearer ${session.accessToken}`);
    }
    request.headers.set("Accept", "application/json");
    if (!authEndpoint) requestClones.set(request, request.clone());
    return request;
  },
  async onResponse({ request, response }) {
    const retry = requestClones.get(request);
    requestClones.delete(request);
    if (response.status !== 401 || !retry || request.url.includes("/auth/login") || request.url.includes("/auth/refresh")) {
      return response;
    }
    const refreshed = await sessionTokens.refreshSession();
    if (!refreshed) return response;
    retry.headers.set("Authorization", `Bearer ${refreshed.accessToken}`);
    return fetch(retry);
  },
});

export function apiError(error: unknown, fallback = "Não foi possível concluir a operação."): Error {
  if (typeof error === "object" && error !== null) {
    if ("detail" in error && typeof error.detail === "string") return new Error(error.detail);
    if ("title" in error && typeof error.title === "string") return new Error(error.title);
    if ("message" in error && typeof error.message === "string") return new Error(error.message);
  }
  return new Error(fallback);
}

export function deviceInput(pushToken?: string): { platform: string; app_version: string; push_token?: string } {
  return {
    platform: Platform.OS,
    app_version: Constants.expoConfig?.version ?? "0.0.0",
    ...(pushToken ? { push_token: pushToken } : {}),
  };
}
