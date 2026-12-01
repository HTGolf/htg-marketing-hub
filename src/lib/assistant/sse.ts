/** Minimal server-sent events reader for the chat. Pure parsing, so it is unit tested. */
import type { StreamEvent } from "./types";

/** Splits buffered text into complete events; returns the events and the unfinished remainder. */
export function parseSse(buffer: string): { events: StreamEvent[]; rest: string } {
  const events: StreamEvent[] = [];
  const frames = buffer.replace(/\r\n/g, "\n").split("\n\n");
  const rest = frames.pop() ?? "";
  for (const frame of frames) {
    const data = frame
      .split("\n")
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data) continue;
    try {
      const parsed = JSON.parse(data) as StreamEvent;
      if (parsed && typeof parsed.type === "string") events.push(parsed);
    } catch {
      // A malformed frame is skipped; the thread is re-read from the server when the stream ends.
    }
  }
  return { events, rest };
}

export async function readEvents(body: ReadableStream<Uint8Array>, onEvent: (e: StreamEvent) => void): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { events, rest } = parseSse(buffer);
    buffer = rest;
    for (const e of events) onEvent(e);
  }
  const { events } = parseSse(`${buffer}\n\n`);
  for (const e of events) onEvent(e);
}
