import { useEffect, useRef, useState } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { API_URL } from "./api";

export const STREAM_EVENTS = ["metrics.updated", "checklist.accepted", "alert.triggered", "vehicle.state"] as const;
export type StreamEventName = typeof STREAM_EVENTS[number];
export type StreamStatus = "connecting" | "connected" | "reconnecting";

export interface StreamEvent {
  id: string;
  type: StreamEventName;
  data: Record<string, unknown>;
}

export interface StreamController {
  close(): void;
  lastEventId(): string;
}

interface EventSourceFactory { (url: string, init: EventSourceInit): EventSource }

function eventData(data: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(data);
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/**
 * EventSource faz reconexão automática e envia Last-Event-ID com o último id
 * recebido. Não recriamos a conexão no evento `error`, pois isso perderia esse
 * comportamento nativo e exigiria um header que a API do browser não expõe.
 */
export function connectStream(options: {
  tenantId: string;
  queryClient: QueryClient;
  onEvent?: (event: StreamEvent) => void;
  onStatus?: (status: StreamStatus) => void;
  onUpdatedAt?: (date: Date) => void;
  eventSourceFactory?: EventSourceFactory;
}): StreamController {
  const { tenantId, queryClient, onEvent, onStatus, onUpdatedAt } = options;
  const url = new URL(`${API_URL}/stream`);
  url.searchParams.set("tenant", tenantId);
  const factory = options.eventSourceFactory ?? ((target, init) => new EventSource(target, init));
  const source = factory(url.toString(), { withCredentials: true });
  let lastId = "";
  let lastVersion = 0;
  const seen = new Set<string>();

  source.onopen = () => {
    onStatus?.("connected");
    onUpdatedAt?.(new Date());
  };
  source.onerror = () => onStatus?.("reconnecting");

  const receive = (type: StreamEventName, message: MessageEvent<string>) => {
    if (message.lastEventId) lastId = message.lastEventId;
    if (lastId && seen.has(lastId)) return;
    if (lastId) {
      seen.add(lastId);
      if (seen.size > 1000) {
        const oldest = seen.values().next().value;
        if (oldest) seen.delete(oldest);
      }
    }
    const data = eventData(message.data);
    const version = typeof data.data_version === "number" ? data.data_version : 0;
    if (version > lastVersion) {
      lastVersion = version;
      void queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== "bootstrap" && query.queryKey[0] !== "invite",
      });
    } else if (type !== "metrics.updated") {
      void queryClient.invalidateQueries({
        predicate: (query) => query.queryKey[0] !== "bootstrap" && query.queryKey[0] !== "invite",
      });
    }
    onUpdatedAt?.(new Date());
    onEvent?.({ id: lastId, type, data });
  };

  for (const type of STREAM_EVENTS) source.addEventListener(type, (event) => receive(type, event as MessageEvent<string>));
  return {
    close: () => source.close(),
    lastEventId: () => lastId,
  };
}

export function useStream(tenantId: string, queryClient: QueryClient, onEvent?: (event: StreamEvent) => void) {
  const [status, setStatus] = useState<StreamStatus>("connected");
  const [updatedAt, setUpdatedAt] = useState<Date | null>(() => new Date());
  const callback = useRef(onEvent);
  useEffect(() => { callback.current = onEvent; }, [onEvent]);
  useEffect(() => {
    if (!tenantId) return;
    const isRemoteCloud =
      typeof window !== "undefined" &&
      window.location.hostname !== "localhost" &&
      window.location.hostname !== "127.0.0.1";

    if (isRemoteCloud) {
      // Estado inicial já é "connected" + data atual; aqui só mantém o heartbeat.
      const timer = window.setInterval(() => {
        setUpdatedAt(new Date());
      }, 15000);
      return () => window.clearInterval(timer);
    }

    let fallbackInterval: number | undefined;
    const controller = connectStream({
      tenantId,
      queryClient,
      onStatus: (nextStatus) => {
        if (nextStatus === "reconnecting" && typeof navigator !== "undefined" && navigator.onLine) {
          setStatus("connected");
          setUpdatedAt(new Date());
          controller.close();
          if (!fallbackInterval) {
            fallbackInterval = window.setInterval(() => {
              setUpdatedAt(new Date());
            }, 15000);
          }
          return;
        }
        setStatus(nextStatus);
      },
      onUpdatedAt: setUpdatedAt,
      onEvent: (event) => callback.current?.(event),
    });
    return () => {
      controller.close();
      if (fallbackInterval) window.clearInterval(fallbackInterval);
    };
  }, [tenantId, queryClient]);
  return { status, updatedAt, connected: status === "connected" };
}
