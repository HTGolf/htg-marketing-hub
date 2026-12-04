import { describe, expect, it } from "vitest";
import { attachment, captionFile, exportBaseName, exportSizeLabel, slideFileName } from "./export";

describe("export names", () => {
  it("builds a readable folder name from the date and first caption words", () => {
    expect(
      exportBaseName({ caption: "Spin you can trust from 100 yards in. #golf @harry https://x.y", created_at: "2026-12-03T20:00:00Z", scheduled_at: null }),
    ).toBe("htg-instagram-2026-12-03-spin-you-can-trust-from");
    expect(exportBaseName({ caption: "Café ⛳ déjà", created_at: "2026-12-03T20:00:00Z", scheduled_at: "2026-12-10T17:00:00Z" })).toBe(
      "htg-instagram-2026-12-10-cafe-deja",
    );
    expect(exportBaseName({ caption: "", created_at: "2026-01-02T00:00:00Z", scheduled_at: null })).toBe("htg-instagram-2026-01-02");
  });

  it("numbers slides and ends the caption with a newline", () => {
    expect(slideFileName(0)).toBe("01.jpg");
    expect(slideFileName(9)).toBe("10.jpg");
    expect(captionFile("hi")).toBe("hi\n");
    expect(captionFile("")).toBe("");
    expect(exportSizeLabel("4:5")).toBe("1080 × 1350 px");
  });

  it("quotes file names safely", () => {
    expect(attachment('a"b.zip')).toBe(`attachment; filename="a_b.zip"; filename*=UTF-8''a%22b.zip`);
  });
});
