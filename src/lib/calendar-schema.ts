import { z } from "zod";
import { CHANNELS, ENTRY_STATUSES } from "@/lib/constants";
import { isValidIsoDate } from "@/lib/calendar";

const blankToNull = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

const isoDate = (label: string) =>
  z
    .string()
    .trim()
    .refine((v) => isValidIsoDate(v), { message: `${label} must be a real date` });

/** Shared by the dialog (client) and the server action. */
export const calendarEntrySchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(120, "Title is too long (120 characters max)"),
    channel: z.enum(CHANNELS, { message: "Choose a channel" }),
    start_date: isoDate("Start date"),
    end_date: z
      .string()
      .nullish()
      .transform(blankToNull)
      .refine((v) => v === null || isValidIsoDate(v), { message: "End date must be a real date" }),
    status: z.enum(ENTRY_STATUSES, { message: "Choose a status" }),
    notes: z.string().max(2000, "Notes are too long (2000 characters max)").nullish().transform(blankToNull),
    item_id: z
      .string()
      .nullish()
      .transform(blankToNull)
      .refine((v) => v === null || z.guid().safeParse(v).success, { message: "Linked item is invalid" }),
  })
  .refine((v) => v.end_date === null || v.end_date >= v.start_date, {
    message: "End date cannot be before the start date",
    path: ["end_date"],
  });

export type CalendarEntryInput = z.input<typeof calendarEntrySchema>;
export type CalendarEntryData = z.output<typeof calendarEntrySchema>;
