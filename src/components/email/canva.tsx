"use client";
import { useState } from "react";
type Design = { id: string; title: string; thumb?: string; edit?: string };
const path = "/api/email/canva";
export function Canva({ importFile, choose }: { importFile: (blob: Blob) => void; choose: () => void }) {
  const [items, setItems] = useState<Design[]>([]);
  const [query, search] = useState("");
  const [page, setPage] = useState(1);
  const [message, note] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(0);
  async function run(id?: string, disconnect = false) {
    setBusy(true);
    note("");
    try {
      const res = await fetch(
        path + (id ? "" : "?query=" + encodeURIComponent(query)),
        id
          ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, page }) }
          : { method: disconnect ? "DELETE" : "GET", cache: "no-store" },
      );
      if (!res.ok) {
        if (!id) {
          setStatus(res.status);
          setItems([]);
        }
        return note((await res.json()).error);
      }
      if (id) {
        importFile(await res.blob());
        return;
      }
      setStatus(disconnect ? 401 : 200);
      const list = disconnect ? [] : (await res.json()).items;
      setItems(list);
      if (!list.length) note(disconnect ? "Disconnected from this browser." : "No matching designs.");
    } catch {
      note("Canva unavailable. Try a local file.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <a className="btn-secondary btn-sm w-full" href="https://www.canva.com/" target="_blank" rel="noreferrer">
        Open Canva ↗
      </a>
      <button className="btn-secondary btn-sm w-full" onClick={choose}>
        Import PNG or JPG
      </button>
      <p className="hint">A Canva page imports as one image. Add editable layers above it here.</p>
      {status === 200 && (
        <>
          <input
            className="field"
            aria-label="Find Canva designs"
            placeholder="Find a design"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <label className="label">
            Page
            <input
              className="field"
              type="number"
              min={1}
              max={1000}
              value={page}
              onChange={(e) => setPage(Number(e.target.value))}
            />
          </label>
        </>
      )}
      {status === 401 && (
        <a className="btn-primary btn-sm" href={path + "?connect=1"} target="_blank" rel="noreferrer">
          Connect Canva ↗
        </a>
      )}
      <button className="btn-secondary btn-sm w-full" disabled={busy} onClick={() => run()}>
        {busy ? "Working…" : !status ? "Load Canva designs" : "Refresh"}
      </button>
      {message && (
        <p className="hint" role="status">
          {message}
        </p>
      )}
      {status === 200 && (
        <button className="btn-quiet btn-sm" onClick={() => run(undefined, true)} disabled={busy}>
          Disconnect
        </button>
      )}
      {items.map((d) => (
        <div key={d.id} className="space-y-1 border-t border-line py-2 text-sm">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {d.thumb && <img referrerPolicy="no-referrer" src={d.thumb} alt="" className="max-h-24" />}
          <div className="truncate">{d.title}</div>
          {d.edit?.startsWith("https://www.canva.com/") && (
            <a href={d.edit} target="_blank" rel="noreferrer" className="underline">
              Edit in Canva ↗
            </a>
          )}
          <button className="btn-secondary btn-sm w-full" disabled={busy} onClick={() => run(d.id)}>
            Import page {page}
          </button>
        </div>
      ))}
    </div>
  );
}
