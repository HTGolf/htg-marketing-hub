"use client";

import { useRef, useState } from "react";
import type { Draft } from "@/lib/email/model";

export function useDesign(initial: Draft) {
  const [draft, setDraft] = useState(initial);
  const [past, setPast] = useState<Draft[]>([]);
  const [future, setFuture] = useState<Draft[]>([]);
  const group = useRef({ key: "", at: 0 });
  function reset(d: Draft) {
    setDraft(d);
    setPast([]);
    setFuture([]);
    group.current.key = "";
  }
  function update(patch: Partial<Draft>, key = "") {
    const now = Date.now();
    if (!key || group.current.key !== key || now - group.current.at > 750) setPast((p) => [...p.slice(-49), draft]);
    group.current = { key, at: now };
    setFuture([]);
    setDraft((d) => ({ ...d, ...patch }));
  }
  function step(redo: boolean) {
    const stack = redo ? future : past;
    const next = stack.at(-1);
    if (!next) return false;
    group.current.key = "";
    (redo ? setPast : setFuture)((p) => [...p, draft]);
    (redo ? setFuture : setPast)(stack.slice(0, -1));
    setDraft(next);
    return true;
  }
  return { draft, reset, update, step, canUndo: !!past.length, canRedo: !!future.length };
}
