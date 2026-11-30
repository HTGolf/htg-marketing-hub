import { describe, expect, it } from "vitest";
import { parseSse, readEvents } from "./sse";

describe("parseSse", () => {
  it("returns complete events and keeps the unfinished rest", () => {
    const { events, rest } = parseSse('event: text\ndata: {"type":"text","text":"Hi"}\n\nevent: done\ndata: {"type":"do');
    expect(events).toEqual([{ type: "text", text: "Hi" }]);
    expect(rest).toBe('event: done\ndata: {"type":"do');
  });

  it("skips malformed frames", () => {
    expect(parseSse("data: nope\n\ndata: {\"type\":\"done\",\"awaitingApproval\":false}\n\n").events).toEqual([
      { type: "done", awaitingApproval: false },
    ]);
  });

  it("reads events split across chunks", async () => {
    const enc = new TextEncoder();
    const chunks = ['event: text\ndata: {"type":"te', 'xt","text":"a"}\n\n', 'data: {"type":"done","awaitingApproval":true}\n\n'];
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const ch of chunks) c.enqueue(enc.encode(ch));
        c.close();
      },
    });
    const seen: unknown[] = [];
    await readEvents(body, (e) => seen.push(e));
    expect(seen).toEqual([{ type: "text", text: "a" }, { type: "done", awaitingApproval: true }]);
  });
});
