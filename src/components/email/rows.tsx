"use client";

import { useState } from "react";
import { blocksSchema, MAX_BLOCKS, type Block, makeBlock } from "@/lib/email/blocks";
import { template, photos, labels } from "@/lib/email/design";
import { z } from "zod";
import ui from "./designer.module.css";
import { CloseIcon, PlusIcon } from "@/components/ui/icons";

const swatches = [
  { label: "Clubhouse", paper: "#F9F7EE", ink: "#153B31", accent: "#153B31" },
  { label: "Tour red", paper: "#FFFFFF", ink: "#13161A", accent: "#BC133E" },
  { label: "Sand", paper: "#F9F0E1", ink: "#392616", accent: "#814425" },
  { label: "Midnight", paper: "#101A2B", ink: "#F2F4F8", accent: "#265DAB" },
];
const savedSchema = z.array(z.object({ name: z.string().max(60), items: blocksSchema })).max(20);
type Saved = z.infer<typeof savedSchema>;
function saved(key: string) {
  try {
    return savedSchema.parse(JSON.parse(localStorage.getItem(key) || "[]"));
  } catch {
    return [];
  }
}
export function Rows({
  storageKey,
  blocks,
  index,
  insert,
  style,
  drag,
  end,
}: {
  storageKey: string;
  blocks: Block[];
  index: number;
  insert: (blocks: Block[]) => void;
  style: (blocks: Block[]) => void;
  drag: (e: React.DragEvent, b: Block[]) => void;
  end: () => void;
}) {
  const [library, setLibrary] = useState<Saved>(() => saved(storageKey));
  const [name, setName] = useState("");
  const [length, setLength] = useState(1);
  const [error, setError] = useState("");
  const product = template("Product feature").blocks!;
  const options = [
    {
      name: "Two photos",
      items: [
        {
          ...product[1],
          src: photos[1].url,
          alt: photos[1].name,
          second: { src: photos[2].url, alt: photos[2].name, url: "" },
        },
      ],
    },
    { name: "Product spotlight", items: product.slice(1, 6) },
    { name: "Headline + button", items: product.filter((b) => b.kind === "heading" || b.kind === "button") },
    {
      name: "Announcement bar",
      items: [
        {
          ...makeBlock("text"),
          text: "New at Harry Taylor Golf",
          align: "center" as const,
          color: "#FFFFFF",
          background: "#BC133E",
          size: 13,
          bold: true,
        },
      ],
    },
    { name: "Tip of the week", items: template("Short game tip").blocks!.slice(2, 7) },
  ];
  function keep(next: Saved) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(savedSchema.parse(next)));
      setLibrary(next);
      setError("");
      setName("");
    } catch {
      setError("Check the blocks and storage space. Save up to 20 rows.");
    }
  }
  function row({ name, items }: Saved[number], i?: number) {
    const fits = blocks.length + items.length <= MAX_BLOCKS;
    const fresh = () => items.map((b) => ({ ...b, id: crypto.randomUUID() }));
    return (
      <div key={name + (i ?? "preset")} className="flex items-center gap-1">
        <button
          className="flex w-full min-w-0 cursor-grab items-center gap-2 rounded-lg border border-line-strong bg-panel px-2 py-3 text-left text-xs hover:bg-panel-hi"
          disabled={!fits}
          draggable={fits}
          onDragStart={(e) => drag(e, fresh())}
          onDragEnd={end}
          onClick={() => insert(fresh())}
        >
          <span aria-hidden className="flex h-8 w-10 shrink-0 gap-0.5 overflow-hidden rounded-sm bg-white p-1">
            {items.length === 1 && items[0].second ? (
              <>
                <span className="flex-1 bg-[#748963]" />
                <span className="flex-1 bg-[#b8b893]" />
              </>
            ) : (
              <span className="flex flex-1 flex-col justify-center gap-0.5">
                {items.slice(0, 5).map((b, k) => (
                  <span
                    key={k}
                    className="mx-auto rounded-[1px]"
                    style={{
                      width: b.kind === "button" ? "60%" : "100%",
                      height: b.kind === "image" ? 12 : 3,
                      background: b.kind === "image" ? "#829e72" : b.kind === "button" ? "#ad1537" : "#545760",
                    }}
                  />
                ))}
              </span>
            )}
          </span>
          <span className="min-w-0 flex-1 wrap-anywhere">{name}</span>
          <PlusIcon size={14} />
        </button>
        {i !== undefined && (
          <button aria-label={"Forget " + name} onClick={() => keep(library.filter((_, k) => k !== i))}>
            <CloseIcon size={16} />
          </button>
        )}
      </div>
    );
  }
  const count = Math.min(length, blocks.length - index);
  return (
    <>
      <h3 className={ui.section}>Brand styles</h3>
      <div className="grid grid-cols-2 gap-2">
        {swatches.map((s) => (
          <button
            key={s.label}
            className="rounded-md border border-line-strong p-1.5 text-xs"
            disabled={!blocks.length}
            onClick={() =>
              style(
                blocks.map((b) => {
                  const mast = b.id === "masthead" || (b.kind === "text" && b.bold && b.size <= 13);
                  return {
                    ...b,
                    background: mast ? s.accent : s.paper,
                    color: mast || b.kind === "button" ? "#FFFFFF" : s.ink,
                    fill: s.accent,
                  };
                }),
              )
            }
          >
            <span className="mb-1 flex overflow-hidden rounded">
              {[s.paper, s.ink, s.accent].map((color, k) => (
                <span className="h-4 flex-1" key={k} style={{ background: color }} />
              ))}
            </span>
            {s.label}
          </button>
        ))}
      </div>
      <h3 className={ui.section}>Ready-made rows</h3>
      {options.map((r) => row(r))}
      <h3 className={ui.section}>Saved rows</h3>
      {library.map((r, i) => row(r, i))}
      {index >= 0 && (
        <>
          <label className="label">
            Save from {labels[blocks[index].kind].toLowerCase()} {index + 1}
            <select className="field mt-1" value={count} onChange={(e) => setLength(+e.target.value)}>
              {blocks.slice(index).map((b, i) => (
                <option key={b.id} value={i + 1}>
                  {i ? "Through " + labels[b.kind].toLowerCase() + " " + (i + index + 1) : "Selected block only"}
                </option>
              ))}
            </select>
          </label>
          <input
            value={name}
            aria-label="Row name"
            maxLength={60}
            onChange={(e) => setName(e.target.value)}
            className="field"
            placeholder="Name this row"
          />
          <button
            className="btn-secondary btn-sm"
            disabled={!name.trim() || library.length >= 20}
            onClick={() => keep([{ name: name.trim(), items: blocks.slice(index, index + count) }, ...library])}
          >
            Save row
          </button>
        </>
      )}
      <p className={ui.hint}>{error || "Reuse saved rows across campaigns in this browser."}</p>
    </>
  );
}
