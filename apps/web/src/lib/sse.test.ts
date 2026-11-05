import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { connectStream, type StreamEvent } from "./sse";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;
  private listeners = new Map<string, Set<EventListener>>();
  constructor(public url: string, public init: EventSourceInit) { FakeEventSource.instances.push(this); }
  addEventListener(type: string, listener: EventListener): void {
    const listeners = this.listeners.get(type) ?? new Set<EventListener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }
  removeEventListener(type: string, listener: EventListener): void { this.listeners.get(type)?.delete(listener); }
  close(): void { this.closed = true; }
  emit(type: string, data: string, lastEventId: string): void {
    const event = new MessageEvent(type, { data, lastEventId });
    this.listeners.get(type)?.forEach((listener) => listener(event));
  }
}

function factory(url: string, init: EventSourceInit): EventSource {
  return new FakeEventSource(url, init) as unknown as EventSource;
}

describe("SSE", () => {
  it("usa cookie, tenant e mantém a conexão nativa na reconexão", () => {
    FakeEventSource.instances = [];
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    const statuses: string[] = [];
    const events: StreamEvent[] = [];
    const controller = connectStream({ tenantId: "tenant-1", queryClient, eventSourceFactory: factory, onStatus: (status) => statuses.push(status), onEvent: (event) => events.push(event) });
    const source = FakeEventSource.instances[0];
    expect(source?.url).toContain("/v1/stream?tenant=tenant-1");
    expect(source?.init.withCredentials).toBe(true);
    source?.onopen?.(new Event("open"));
    source?.emit("metrics.updated", JSON.stringify({ data_version: 7 }), "41");
    source?.onerror?.(new Event("error"));
    expect(source?.closed).toBe(false);
    // O browser reenvia Last-Event-ID automaticamente nesta mesma instância.
    source?.onopen?.(new Event("open"));
    source?.emit("checklist.accepted", JSON.stringify({ id: "checklist-1" }), "42");
    source?.emit("checklist.accepted", JSON.stringify({ id: "duplicado" }), "42");
    expect(controller.lastEventId()).toBe("42");
    expect(statuses).toEqual(["connected", "reconnecting", "connected"]);
    expect(events).toHaveLength(2);
    expect(invalidate).toHaveBeenCalledTimes(2);
    controller.close();
    expect(source?.closed).toBe(true);
  });
});
