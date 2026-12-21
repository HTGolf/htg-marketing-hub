"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { ArrowRightIcon, SparkIcon, ImageIcon, PlusIcon } from "@/components/ui/icons";
import { type Draft, type Setup } from "@/lib/email/model";
import { type Block, type BlockKind, makeBlock, MAX_BLOCKS, imageSource } from "@/lib/email/blocks";
import { Rows } from "./rows";
import { Generate } from "./generate";
import { labels, place } from "@/lib/email/design";
import { Inspector, Library, SymbolIcon, Tool } from "./controls";
import ui from "./designer.module.css";

const Graphic = dynamic(() => import("./graphic"), { ssr: false });
type Panel = "Blocks" | "Rows" | "Photos" | "Luna";
type Mobile = "Add" | "Canvas" | "Edit";
type Props = {
  browse: () => void;
  rowsKey: string;
  draft: Draft;
  update: (patch: Partial<Draft>, group?: string) => void;
  canUndo: boolean;
  canRedo: boolean;
  step: (redo: boolean) => void;
  brief: string;
  setBrief: (brief: string) => void;
  source: string;
  write: () => void;
  setup: Setup;
  save: () => void;
  review: () => void;
  dirty: boolean;
  busy: boolean;
};
const kinds = Object.keys(labels) as BlockKind[];
const panels: Panel[] = ["Blocks", "Rows", "Photos", "Luna"];

function Editable({
  block: b,
  phone,
  edit,
  onText,
  finish,
}: {
  block: Block;
  phone: boolean;
  edit: boolean;
  onText: (value: string) => void;
  finish: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (edit && field.current) {
      field.current.focus();
      field.current.select();
    }
  }, [edit]);
  useEffect(() => {
    const input = field.current;
    if (input) {
      input.style.height = "auto";
      input.style.height = input.scrollHeight + "px";
    }
  }, [edit, b.text, b.size, b.font, b.inset]);
  const style: React.CSSProperties = {
    fontFamily: b.font + ", " + (b.font === "Georgia" ? "serif" : "sans-serif"),
    fontSize: b.size,
    fontWeight: b.bold ? 700 : 400,
    fontStyle: b.italic ? "italic" : "normal",
    lineHeight: b.kind === "text" ? 1.55 : b.kind === "heading" ? 1.15 : 1.25,
    textDecoration: b.url && b.kind !== "button" ? "underline" : "none",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere",
  };
  const image = b.kind === "image" ? imageSource(b.src) : "";
  if (b.kind === "image" && b.second)
    return (
      <div style={{ display: "grid", gridTemplateColumns: phone ? "1fr" : "1fr 1fr" }}>
        {[b, b.second].map((p, i) => (
          <div key={i} data-photo={i}>
            {imageSource(p.src) ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                data-photo={i}
                src={imageSource(p.src)}
                alt={p.alt}
                draggable={false}
                referrerPolicy="no-referrer"
                style={{ display: "inline-block", width: b.width + "%", height: "auto", borderRadius: b.radius }}
              />
            ) : (
              <span data-photo={i} className={ui.noPhoto}>
                Choose a photo
              </span>
            )}
          </div>
        ))}
      </div>
    );
  if (b.kind === "image")
    return image ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={image}
        draggable={false}
        alt={b.alt}
        referrerPolicy="no-referrer"
        style={{ display: "inline-block", width: b.width + "%", height: "auto", borderRadius: b.radius }}
      />
    ) : (
      <div className={ui.noPhoto}>
        <ImageIcon size={28} />
        Choose a photo
      </div>
    );
  if (b.kind === "divider")
    return <div style={{ display: "inline-block", height: 2, width: b.width + "%", background: b.fill }} />;
  if (b.kind === "spacer") return null;
  if (edit)
    return (
      <textarea
        ref={field}
        rows={1}
        aria-label="Edit on canvas"
        value={b.text}
        onChange={(e) => onText(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === "Escape") finish();
        }}
        style={{ ...style, textAlign: b.align, background: b.kind === "button" ? b.fill : "transparent" }}
        className={ui.inline}
      />
    );
  const button = b.kind === "button";
  return (
    <div
      style={{
        ...style,
        ...(button
          ? {
              background: b.fill,
              borderRadius: b.radius,
              padding: "14px 24px",
              display: "inline-block",
              maxWidth: "100%",
            }
          : {}),
      }}
    >
      {b.text || "Click to edit"}
    </div>
  );
}

export function Designer({
  rowsKey,
  browse,
  draft,
  update,
  step,
  canUndo,
  canRedo,
  brief,
  setBrief,
  source,
  write,
  setup,
  save,
  review,
  dirty,
  busy,
}: Props) {
  const blocks = draft.blocks ?? [];
  const [secondary, setSecondary] = useState(false);
  const [art, setArt] = useState(false);
  const [selection, select] = useState<string>();
  const [editing, edit] = useState<string>();
  const [panel, setPanel] = useState<Panel>("Blocks");
  const [mode, setMode] = useState<Mobile>("Canvas");
  const [mobile, setMobile] = useState(false);
  const [gap, setGap] = useState<number>();
  const dragged = useRef<Block[] | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(600);
  const selected = blocks.find((b) => b.id === selection) ?? blocks.find((b) => b.kind === "heading") ?? blocks[0];
  const index = blocks.indexOf(selected);
  const full = blocks.length >= MAX_BLOCKS;
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setAvailable(entry.contentRect.width);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    function keys(event: KeyboardEvent) {
      if (
        busy ||
        document.querySelector("dialog[open]") ||
        !(event.metaKey || event.ctrlKey) ||
        (event.target as Element)?.closest("input, textarea, [contenteditable]")
      )
        return;
      if (event.key.toLowerCase() === "z") {
        event.preventDefault();
        step(event.shiftKey);
      } else if (event.key.toLowerCase() === "y") {
        event.preventDefault();
        step(true);
      }
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [busy, step]);
  function focusBlock(id: string, scroll = false) {
    if (id !== selection) setSecondary(false);
    select(id);
    edit(undefined);
    setMode("Canvas");
    if (scroll)
      requestAnimationFrame(() => {
        const node = Array.from(stage.current?.querySelectorAll<HTMLElement>("[data-block]") ?? []).find(
          (el) => el.dataset.block === id,
        );
        if (node && stage.current) {
          const rect = node.getBoundingClientRect(),
            parent = stage.current.getBoundingClientRect();
          if (rect.top < parent.top || rect.bottom > parent.bottom)
            stage.current.scrollTop += rect.top - parent.top - 48;
        }
      });
  }
  function modify(patch: Partial<Block>) {
    if (!selected || busy) return;
    update(
      { blocks: blocks.map((b) => (b.id === selected.id ? { ...b, ...patch } : b)) },
      selected.id + ":" + Object.keys(patch)[0],
    );
  }
  function insert(b: Block, at = index + 1) {
    if (busy) return;
    const next = place(blocks, b, at);
    if (next !== blocks) update({ blocks: next });
    focusBlock(b.id, true);
  }
  function insertRow(items: Block[], at = index + 1) {
    if (items.length === 1) {
      insert(items[0], at);
      return;
    }
    if (!items.length || items.length + blocks.length > MAX_BLOCKS || busy) return;
    const next = [...blocks];
    next.splice(at, 0, ...items);
    update({ blocks: next });
    focusBlock(items[0].id, true);
  }
  function startDrag(event: React.DragEvent, block: Block | Block[]) {
    if (busy) {
      event.preventDefault();
      return;
    }
    dragged.current = Array.isArray(block) ? block : [block];
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", dragged.current[0].id);
  }
  function endDrag() {
    dragged.current = null;
    setGap(undefined);
  }
  function move(action: "up" | "down" | "duplicate" | "delete") {
    if (!selected || busy) return;
    if (action === "delete") {
      const next = blocks.filter((b) => b.id !== selected.id);
      update({ blocks: next });
      select(next[Math.min(next.length - 1, index)]?.id);
      edit(undefined);
      if (!next.length) setMode("Add");
    } else if (action === "duplicate") insert({ ...selected, id: crypto.randomUUID() });
    else insert(selected, action === "up" ? index - 1 : index + 2);
  }
  function addPanel(p: Panel) {
    setPanel(p);
    setMode("Add");
  }
  function pick(url: string, name: string) {
    if (selected?.kind === "image") {
      modify(
        secondary && selected.second
          ? { second: { ...selected.second, src: url, alt: name } }
          : { src: url, alt: name },
      );
      focusBlock(selected.id, true);
    } else if (!full) insert({ ...makeBlock("image"), src: url, alt: name });
  }
  const width = mobile ? 360 : 600;
  return (
    <div className={ui.designer}>
      {art && (
        <Graphic
          storageKey={rowsKey + ":art"}
          storage={setup.storage}
          src={imageSource(
            (selected?.kind === "image"
              ? secondary && selected.second
                ? selected.second
                : selected
              : blocks.find((b) => b.kind === "image" && b.id !== "masthead" && b.src !== "/email-assets/logo.png")
            )?.src || "",
          )}
          close={() => setArt(false)}
          apply={(url, alt) => {
            pick(url, alt);
            setArt(false);
          }}
        />
      )}
      <div className={ui.bar}>
        <div className={ui.subject}>
          <input
            aria-label="Subject line"
            placeholder="Add a subject line"
            value={draft.subject}
            maxLength={140}
            onChange={(e) => update({ subject: e.target.value }, "subject")}
          />
          <span>{dirty ? "Unsaved" : setup.storage ? "Saved" : "On device"}</span>
        </div>
        <div className={ui.tools}>
          <Tool label="Undo" disabled={!canUndo} onClick={() => step(false)}>
            <SymbolIcon name="undo" />
          </Tool>
          <Tool label="Redo" disabled={!canRedo} onClick={() => step(true)}>
            <SymbolIcon name="redo" />
          </Tool>
          <span className={ui.sep} />
          <Tool
            label="Desktop canvas"
            active={!mobile}
            onClick={() => {
              setMode("Canvas");
              setMobile(false);
            }}
          >
            <SymbolIcon name="desktop" />
          </Tool>
          <Tool
            label="Phone canvas"
            active={mobile}
            onClick={() => {
              setMode("Canvas");
              setMobile(true);
            }}
          >
            <SymbolIcon name="phone" />
          </Tool>
        </div>
        <div className={ui.actions}>
          <button className="btn-secondary btn-sm" disabled={!dirty} onClick={save}>
            {setup.storage ? "Save draft" : "Save locally"}
          </button>
          <button className="btn-primary btn-sm" onClick={review}>
            Preview &amp; send <ArrowRightIcon size={15} />
          </button>
        </div>
      </div>
      <div className={ui.mode}>
        {(["Add", "Canvas", "Edit"] as const).map((value) => (
          <button
            key={value}
            aria-pressed={value === mode}
            disabled={!selected && value === "Edit"}
            onClick={() => setMode(value)}
          >
            {value === "Add"
              ? "+ Add"
              : value === "Edit"
                ? selected
                  ? "Edit " + labels[selected.kind].toLowerCase()
                  : "Edit"
                : value}
          </button>
        ))}
      </div>
      <div className={ui.workspace} data-mode={mode}>
        <aside className={ui.left} aria-label="Design library">
          <div className={ui.panelTabs}>
            {panels.map((p) => (
              <button key={p} aria-pressed={panel === p} onClick={() => addPanel(p)}>
                {p === "Luna" && <SparkIcon size={13} />}
                {p}
              </button>
            ))}
          </div>
          <div className={ui.sideBody}>
            {panel === "Blocks" && (
              <>
                <button className="btn-secondary btn-sm w-full" onClick={browse}>
                  Browse templates
                </button>
                <button className="btn-secondary btn-sm w-full" onClick={() => addPanel("Luna")}>
                  <SparkIcon size={15} />
                  Build with AI
                </button>
                <h3 className={ui.section}>Add a block</h3>
                <div className={ui.pieces}>
                  {kinds.map((kind) => (
                    <button
                      key={kind}
                      aria-label={"Add " + labels[kind].toLowerCase()}
                      draggable={!full && !busy}
                      disabled={full}
                      onDragStart={(e) => startDrag(e, makeBlock(kind))}
                      onDragEnd={endDrag}
                      onClick={() => insert(makeBlock(kind))}
                    >
                      <SymbolIcon name={kind} size={23} />
                      {labels[kind]}
                    </button>
                  ))}
                </div>
                <p className={ui.hint}>
                  {full
                    ? "40 blocks reached. Remove a block to add another."
                    : "Drag onto the canvas or click to add below the selected block."}
                </p>
                <button
                  className="btn-secondary btn-sm w-full"
                  disabled={full && selected?.kind !== "image"}
                  onClick={() => setArt(true)}
                >
                  <ImageIcon size={15} />
                  Design banner
                </button>
                <h3 className={ui.section}>
                  Layers <span>{blocks.length}</span>
                </h3>
                <div className={ui.layers}>
                  {blocks.map((b, i) => (
                    <button
                      draggable={!busy}
                      key={b.id}
                      aria-label={"Select " + labels[b.kind] + " " + (i + 1)}
                      aria-pressed={b === selected}
                      onClick={() => focusBlock(b.id, true)}
                      onDragStart={(e) => startDrag(e, b)}
                      onDragEnd={endDrag}
                    >
                      <SymbolIcon name="grip" size={15} />
                      <SymbolIcon name={b.kind} size={16} />
                      <span>{(b.kind === "image" ? b.alt : b.text) || labels[b.kind]}</span>
                    </button>
                  ))}
                </div>
              </>
            )}
            {panel === "Rows" && (
              <Rows
                storageKey={rowsKey}
                blocks={blocks}
                index={index}
                insert={insertRow}
                style={(blocks) => update({ blocks })}
                drag={startDrag}
                end={endDrag}
              />
            )}
            {panel === "Photos" && (
              <>
                <button
                  className="btn-secondary btn-sm w-full"
                  disabled={full && selected?.kind !== "image"}
                  onClick={() => setArt(true)}
                >
                  <ImageIcon size={15} />
                  Design banner
                </button>
                <div className={ui.section}>{selected?.kind === "image" ? "Replace photo" : "Insert photo"}</div>
                {full && selected?.kind !== "image" ? (
                  <p className={ui.hint}>Select an image to replace it or remove a block first.</p>
                ) : (
                  <Library storage={setup.storage} choose={(p) => pick(p.url, p.name)} />
                )}
              </>
            )}
            {panel === "Luna" && (
              <>
                <h3 className={ui.section}>Creative brief</h3>
                {source && <p className={ui.hint}>{source}</p>}
                <textarea
                  className="field"
                  rows={8}
                  maxLength={8000}
                  aria-label="Creative brief"
                  placeholder="Describe your product, offer and goal."
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                />
                <Generate
                  draft={draft}
                  index={index}
                  brief={brief}
                  enabled={setup.ai && !busy}
                  apply={(proposal, single) => {
                    if (single) insertRow(proposal.blocks!);
                    else {
                      update({ ...proposal, segment: draft.segment });
                      focusBlock(proposal.blocks![0].id, true);
                    }
                  }}
                />
                <button
                  className="btn-secondary btn-sm"
                  disabled={busy || !setup.ai || brief.trim().length < 2}
                  onClick={write}
                >
                  <SparkIcon size={14} />
                  Rewrite copy only
                </button>
                <p className={ui.hint}>
                  {setup.ai
                    ? "Update the subject, preview, main heading, message and button. Keep your design."
                    : "Connect AI in Settings to draft copy."}
                </p>
              </>
            )}
          </div>
        </aside>
        <div
          ref={stage}
          className={ui.stage}
          data-testid="design-stage"
          onDragOver={(e) => {
            if (!dragged.current) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = "move";
            const nodes = Array.from(e.currentTarget.querySelectorAll("[data-block]"));
            const before = nodes.findIndex((el) => {
              const r = el.getBoundingClientRect();
              return e.clientY < r.top + r.height / 2;
            });
            setGap(before < 0 ? blocks.length : before);
            const rect = e.currentTarget.getBoundingClientRect();
            if (e.clientY < rect.top + 42) e.currentTarget.scrollTop -= 18;
            if (e.clientY > rect.bottom - 42) e.currentTarget.scrollTop += 18;
          }}
          onDrop={(e) => {
            e.preventDefault();
            if (dragged.current) insertRow(dragged.current, gap ?? blocks.length);
            endDrag();
          }}
        >
          <div className={ui.paper} style={{ width, zoom: Math.min(1, available / width) }}>
            {!blocks.length && (
              <button className={ui.empty} onClick={() => addPanel("Blocks")}>
                <PlusIcon size={28} />
                Add your first block
              </button>
            )}
            {blocks.map((b, i) => {
              const text = ["text", "heading", "button"].includes(b.kind);
              return (
                <div
                  role="group"
                  aria-label={labels[b.kind] + " block"}
                  key={b.id}
                  className={ui.block}
                  tabIndex={0}
                  data-block={b.id}
                  data-selected={selected === b}
                  data-drop={
                    gap === i ? "before" : i === blocks.length - 1 && gap === blocks.length ? "after" : undefined
                  }
                  style={{
                    background: b.background,
                    color: b.color,
                    textAlign: b.align,
                    padding: b.padding + "px " + b.inset + "px",
                    lineHeight: 0,
                  }}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      focusBlock(b.id);
                      if (text) edit(b.id);
                      else setMode("Edit");
                    }
                  }}
                  onClick={(e) => {
                    if (e.target instanceof HTMLTextAreaElement || busy) return;
                    focusBlock(b.id);
                    if (text) edit(b.id);
                    else if (b.kind === "image") {
                      setSecondary((e.target as HTMLElement).dataset.photo === "1");
                      addPanel("Photos");
                    }
                  }}
                  draggable={editing !== b.id && !busy}
                  onDragStart={(e) => startDrag(e, b)}
                  onDragEnd={endDrag}
                >
                  <Editable
                    phone={mobile || available <= 480}
                    block={b}
                    edit={editing === b.id}
                    onText={(value) => modify({ text: value })}
                    finish={() => edit(undefined)}
                  />
                  {selected === b && editing !== b.id && (
                    <span className={ui.handle} aria-hidden>
                      <SymbolIcon name="grip" size={16} />
                    </span>
                  )}
                </div>
              );
            })}
            <div className={ui.footer}>
              Harry Taylor Golf
              <br />
              {setup.address || "Business mailing address"}
              <br />
              <u>Unsubscribe</u>
            </div>
          </div>
        </div>
        <aside className={ui.right} aria-label="Block properties">
          {selected ? (
            <Inspector
              key={selected.id}
              block={selected}
              count={blocks.length}
              index={index}
              act={move}
              update={modify}
              images={(second) => {
                setSecondary(!!second);
                addPanel("Photos");
              }}
            />
          ) : (
            <p className={ui.hint}>Choose a block to adjust its appearance and spacing.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
