import { renderToBuffer } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { BriefDocument } from "./brief";
import type { MarketingItem } from "@/lib/types";

describe("BriefDocument", () => {
  it("renders a valid PDF", async () => {
    const item: MarketingItem = {
      id: "1",
      title: "Junior commercial",
      category: "Commercial",
      product_line: "Junior Sets",
      idea: "Idea",
      status: "Planned",
      shoot_date: "2026-12-13",
      shoot_location: "Practice area",
      deliverables: "30s hero",
      brief: { goal: "More fitting quizzes", audience: "Parents", clarifications: [{ question: "Where will it run?", answer: "Reels" }] },
      concept: {
        hook: "h",
        story: "s",
        key_message: "k",
        proof: "p",
        call_to_action: "c",
        tone_notes: "t",
      },
      locations: [{ name: "n", why_it_fits: "w", what_to_shoot: "s", check_before_booking: "c" }],
      shot_list: [
        {
          number: 1,
          scene: "s",
          framing: "f",
          action: "a",
          talent: "t",
          product: "p",
          props: "pr",
          est_minutes: 15,
          priority: "must",
        },
      ],
      brand_check: null,
      created_by: null,
      created_at: "",
      updated_at: "",
    };
    const buf = await renderToBuffer(
      <BriefDocument item={item} guardrails={{ tone: "Educational", doNots: ["Compete on discounts"] }} />,
    );
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });
});
