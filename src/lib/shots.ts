import type { Shot } from "@/lib/ai/schemas";

export interface ShotGroup {
  /** Place name shared by the shots, e.g. "Practice green". */
  scene: string;
  shots: { shot: Shot; detail: string }[];
  minutes: number;
}

export interface ShotTotals {
  must: number;
  nice: number;
  total: number;
  count: number;
  mustCount: number;
}

const minutesOf = (s: { est_minutes: number }) => Math.max(0, Number(s.est_minutes) || 0);

export function totalMinutes(shots: { est_minutes: number }[] | null | undefined): number {
  return (shots ?? []).reduce((sum, s) => sum + minutesOf(s), 0);
}

export function shotTotals(shots: Shot[] | null | undefined): ShotTotals {
  const list = shots ?? [];
  let must = 0;
  let nice = 0;
  let mustCount = 0;
  for (const s of list) {
    if (s.priority === "must") {
      must += minutesOf(s);
      mustCount += 1;
    } else nice += minutesOf(s);
  }
  return { must, nice, total: must + nice, count: list.length, mustCount };
}

/**
 * Splits "Practice green, golden hour" into the place ("Practice green") and the detail ("golden hour").
 * Text without a comma is all place.
 */
export function splitScene(scene: string): { place: string; detail: string } {
  const text = (scene ?? "").trim();
  const i = text.indexOf(",");
  if (i === -1) return { place: text, detail: "" };
  return { place: text.slice(0, i).trim(), detail: text.slice(i + 1).trim() };
}

/**
 * Groups shots by place, in order of each place's first appearance; shots keep their numbers.
 * Matching ignores case and surrounding whitespace.
 */
export function groupShotsByScene(shots: Shot[] | null | undefined): ShotGroup[] {
  const groups = new Map<string, ShotGroup>();
  for (const shot of shots ?? []) {
    const { place, detail } = splitScene(shot.scene);
    const label = place || "Unassigned";
    const key = label.toLowerCase();
    let group = groups.get(key);
    if (!group) {
      group = { scene: label, shots: [], minutes: 0 };
      groups.set(key, group);
    }
    group.shots.push({ shot, detail });
    group.minutes += minutesOf(shot);
  }
  return [...groups.values()];
}
