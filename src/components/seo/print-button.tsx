"use client";

/** Opens the browser's print dialog (which can also save the page as a PDF). */
export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} data-testid="print-now">
      Print or save as PDF
    </button>
  );
}
