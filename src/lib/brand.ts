/** Returns the body text under a `## Heading` in the brand vision markdown, or "" if absent. */
export function extractSection(markdown: string, heading: string): string {
  const lines = markdown.split(/\r?\n/);
  const wanted = heading.trim().toLowerCase();
  const out: string[] = [];
  let inside = false;
  for (const line of lines) {
    const m = /^#{1,6}\s+(.*)$/.exec(line);
    if (m) {
      if (inside) break;
      inside = m[1].trim().toLowerCase() === wanted;
      continue;
    }
    if (inside) out.push(line);
  }
  return out.join("\n").trim();
}

function bullets(body: string): string[] {
  return body
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*]|\d+\.)\s+/, "").trim())
    .filter(Boolean);
}

export interface Guardrails {
  tone: string;
  doNots: string[];
}

/** Short summary of tone and do-nots for the PDF "Brand guardrails" box. */
export function brandGuardrails(markdown: string): Guardrails {
  return {
    tone: extractSection(markdown, "Creative Tone"),
    doNots: bullets(extractSection(markdown, "Do Not")),
  };
}
