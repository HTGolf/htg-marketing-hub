// Single source of truth for colours used outside CSS (the PDF renderer).
// src/app/globals.css defines the same tokens for the web UI; keep them in sync.
export const colors = {
  brand: "#BC133E",
  brandSoft: "#FBECF0",
  ink: "#141414",
  ink2: "#2E2E2C",
  muted: "#5D5F63",
  line: "#E6E3DE",
  lineStrong: "#D3CFC8",
  surface: "#F6F5F2",
  warn: "#8A4B00",
  warnSoft: "#FDF3E2",
  warnLine: "#F0D3A4",
  white: "#FFFFFF",
} as const;
