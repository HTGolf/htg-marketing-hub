import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildZip, readStoredZip } from "./zip";

describe("buildZip", () => {
  it("round-trips names and bytes", () => {
    const a = new Uint8Array([1, 2, 3, 4, 255]);
    const b = Buffer.from("Caption with emoji ⛳ and #golf\n", "utf8");
    const zip = buildZip([
      { name: "post/01.jpg", data: a },
      { name: "post/caption.txt", data: b },
    ]);
    const back = readStoredZip(zip);
    expect([...back.keys()]).toEqual(["post/01.jpg", "post/caption.txt"]);
    expect([...back.get("post/01.jpg")!]).toEqual([...a]);
    expect(back.get("post/caption.txt")!.toString("utf8")).toBe(b.toString("utf8"));
  });

  it("is readable by the system unzip when there is one", () => {
    let hasUnzip = true;
    try {
      execFileSync("unzip", ["-v"], { stdio: "ignore" });
    } catch {
      hasUnzip = false;
    }
    if (!hasUnzip) return;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zip-"));
    const file = path.join(dir, "t.zip");
    fs.writeFileSync(file, buildZip([{ name: "x/hello.txt", data: Buffer.from("hi") }]));
    const listing = execFileSync("unzip", ["-t", file]).toString();
    expect(listing).toMatch(/No errors detected/);
  });
});
