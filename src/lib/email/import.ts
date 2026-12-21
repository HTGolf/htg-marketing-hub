import Papa from "papaparse";
import { z } from "zod";

export const contactSchema = z.object({
  email: z.email().max(254).toLowerCase(),
  first_name: z.string().max(80),
  status: z.enum(["subscribed", "blocked", "unknown"]),
  consent_at: z.string().max(120).nullable(),
  prelaunch: z.boolean(),
  buyer: z.boolean(),
});
export type Contact = z.infer<typeof contactSchema>;
export type List = "main" | "prelaunch" | "suppressions";

export function parseList(csv: string, list: List) {
  const result = Papa.parse<Record<string, string>>(csv, {
    delimiter: ",",
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim().toLowerCase(),
  });
  const required =
    list === "suppressions"
      ? ["email"]
      : ["email", "email marketing consent", "email suppressions", "email list suppressions"];
  if (
    result.errors.length ||
    Object.keys(result.meta.renamedHeaders ?? {}).length ||
    !required.every((h) => result.meta.fields?.includes(h))
  ) {
    throw new Error(
      "Check the CSV. List exports need Email, Email Marketing Consent, Email Suppressions and Email List Suppressions.",
    );
  }
  const rows = new Map<string, Contact>();
  let invalid = 0,
    duplicates = 0;
  for (const r of result.data) {
    const email = r.email?.trim().toLowerCase();
    if (!z.email().max(254).safeParse(email).success) {
      invalid++;
      continue;
    }
    const consent = r["email marketing consent"]?.trim().toUpperCase();
    const blocked =
      list === "suppressions" ||
      consent === "UNSUBSCRIBED" ||
      ["email suppressions", "email list suppressions", "email list suppressions reasons"].some(
        (k) => !!r[k]?.trim() && !/^\[\s*\]$/.test(r[k].trim()),
      );
    const prior = rows.get(email);
    if (prior) duplicates++;
    const status =
      blocked || prior?.status === "blocked"
        ? "blocked"
        : consent === "SUBSCRIBED" && prior?.status !== "unknown"
          ? "subscribed"
          : "unknown";
    rows.set(email, {
      email,
      status,
      first_name: r["first name"]?.trim().slice(0, 80) || "",
      prelaunch: list === "prelaunch",
      buyer: !!prior?.buyer || Number(r["historic number of orders"]) > 0,
      consent_at: r["email marketing consent timestamp"]?.trim().slice(0, 120) || null,
    });
  }
  const contacts = [...rows.values()];
  const subscribed = contacts.filter((r) => r.status === "subscribed").length;
  const blocked = contacts.filter((r) => r.status === "blocked").length;
  return { contacts, invalid, duplicates, subscribed, blocked, unknown: contacts.length - subscribed - blocked };
}
