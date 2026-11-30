// Colours used outside CSS. The web UI reads its tokens from src/app/globals.css; these are the few places
// that cannot (browser chrome metadata, and the printed PDF brief, which stays light on purpose).

/** Browser chrome for the app: mirrors --canvas in globals.css. */
export const chrome = {
  themeColor: "#07080A",
} as const;

/** The PDF brief's palette: a printed document, light paper and HTG red. */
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
