"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { AGENTS, AGENT_IDS, unavailableReason } from "@/lib/agents/registry";
import { AGENTS_SETUP_MESSAGE, isMissingAgentsTable } from "@/lib/agents/store";
import { requireUser } from "@/lib/supabase/server";

const schema = z
  .object({
    agentId: z.enum(AGENT_IDS),
    enabled: z.literal("on").optional(),
    schedule: z.enum(["off", "daily", "weekly"]),
    weekday: z.coerce.number().int().min(0).max(6).optional(),
    budget: z.coerce.number({ message: "Enter a budget in dollars" }).min(0, "The budget can't be negative").max(10_000, "Keep the budget under $10,000"),
  })
  .refine((v) => v.schedule !== "weekly" || v.weekday !== undefined, { message: "Pick a day for the weekly run", path: ["weekday"] });

/** Saves one agent's enable switch, schedule and monthly budget. */
export async function saveAgentSettings(formData: FormData) {
  const { supabase, user } = await requireUser();
  const raw = Object.fromEntries(["agentId", "enabled", "schedule", "weekday", "budget"].map((k) => [k, formData.get(k) ?? undefined]));
  if (raw.weekday === "") delete raw.weekday;
  const parsed = schema.safeParse(raw);
  const back = (q: string) => `/agents/${AGENT_IDS.includes(raw.agentId as never) ? String(raw.agentId) : ""}?${q}`;
  if (!parsed.success) redirect(back(`error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Check the settings")}`));
  const v = parsed.data;
  if (unavailableReason(AGENTS[v.agentId])) redirect(back(`error=${encodeURIComponent("This agent isn't available yet.")}`));

  const { data: existing, error: readError } = await supabase.from("agent_settings").select("schedule,weekday,schedule_set_at").eq("agent_id", v.agentId).maybeSingle();
  if (readError) redirect(back(`error=${encodeURIComponent(isMissingAgentsTable(readError) ? AGENTS_SETUP_MESSAGE : readError.message)}`));
  const weekday = v.schedule === "weekly" ? (v.weekday ?? null) : null;
  const changed = !existing || existing.schedule !== v.schedule || (existing.weekday ?? null) !== weekday;
  const now = new Date().toISOString();
  const { error } = await supabase.from("agent_settings").upsert(
    {
      agent_id: v.agentId,
      enabled: v.enabled === "on",
      schedule: v.schedule,
      weekday,
      monthly_budget_usd: Math.round(v.budget * 100) / 100,
      // A changed schedule starts from its next slot: it never back-fills earlier days.
      schedule_set_at: changed ? now : existing.schedule_set_at,
      updated_by: user.id,
      updated_at: now,
    },
    { onConflict: "agent_id" },
  );
  if (error) redirect(back(`error=${encodeURIComponent(isMissingAgentsTable(error) ? AGENTS_SETUP_MESSAGE : error.message)}`));
  revalidatePath("/agents");
  redirect(back("saved=1"));
}
