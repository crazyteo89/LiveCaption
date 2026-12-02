import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type TimerMessage = { op: "set" | "clear"; id: number; ms?: number; repeat?: boolean };

class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent<number>) => void) | null = null;
  messages: TimerMessage[] = [];

  constructor(_url: string) {
    FakeWorker.instances.push(this);
  }

  postMessage(message: TimerMessage) {
    this.messages.push(message);
  }

  emit(id: number) {
    this.onmessage?.({ data: id } as MessageEvent<number>);
  }
}

class TestURL extends URL {
  static override createObjectURL() {
    return "blob:timer-test";
  }
}

describe("timer per l'ascolto in secondo piano", () => {
  beforeEach(() => {
    vi.resetModules();
    FakeWorker.instances = [];
    vi.stubGlobal("Worker", FakeWorker);
    vi.stubGlobal("URL", TestURL);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("usa il Web Worker per volume e chiusura del blocco", async () => {
    const { bgClear, bgInterval, bgTimeout } = await import("@/lib/bg-timer");
    const sample = vi.fn();
    const stop = vi.fn();
    const sampleId = bgInterval(sample, 50);
    const stopId = bgTimeout(stop, 10_000);
    const worker = FakeWorker.instances[0]!;

    expect(worker.messages).toEqual([
      { op: "set", id: sampleId, ms: 50, repeat: true },
      { op: "set", id: stopId, ms: 10_000, repeat: false },
    ]);

    worker.emit(sampleId);
    worker.emit(stopId);
    expect(sample).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();

    bgClear(sampleId);
    worker.emit(sampleId);
    expect(sample).toHaveBeenCalledOnce();
  });
});
