// Single source of truth for colours used outside CSS (the PDF renderer).
// src/app/globals.css defines the same tokens for the web UI; keep them in sync.
export const colors = {
  brand: "#BC133E",
  ink: "#111111",
  muted: "#5F6368",
  line: "#E5E5E5",
  surface: "#F7F7F7",
  white: "#FFFFFF",
} as const;
