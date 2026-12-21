import { z } from "zod";
import { PRODUCT_LINES } from "@/lib/constants";

export const channels = ["Instagram", "TikTok", "YouTube", "Meta ads", "Website", "Email", "Other"] as const;
export const tactics = [
  "Quick lesson",
  "Side-by-side test",
  "Fitting guide",
  "Customer story",
  "Offer",
  "Behind the scenes",
] as const;
export const gaps = {
  Proof: "Film a baseline and three attempts from the same spot. Show the misses and mark landing points.",
  Clarity: "Define one technical term with a close-up, then have a beginner repeat the check.",
  "Audience fit": "Show two different golfers facing the same decision. Explain who should skip each option.",
  "Next step": "Give viewers one drill to try today. End with a specific question about their result.",
  Trust: "Have Harry explain a design tradeoff on camera and show when the alternative makes sense.",
  "Follow-up": "Answer a recurring question from the comments with a demonstration and invite the next question.",
};
export const metrics = [
  "Saves per 1,000 views",
  "Product clicks per 1,000 views",
  "Completed views per 1,000 starts",
  "Comments per 1,000 views",
] as const;
const note = z.string().trim().min(1, "Complete each observation.").max(400);
const count = z.int().min(0).nullable();
export const observation = z.object({
  brand: z.string().trim().min(1).max(80),
  channel: z.enum(channels),
  product: z.enum(PRODUCT_LINES),
  url: z
    .url({ protocol: /^https?$/ })
    .max(800)
    .refine((v) => URL.canParse(v) && !new URL(v).username && !new URL(v).password, "Use a public link."),
  tactic: z.enum(tactics),
  gap: z.enum(Object.keys(gaps) as (keyof typeof gaps)[]),
  strength: note,
  question: note,
  hook: z.string().trim().min(1).max(140),
  action: note,
  metric: z.enum(metrics),
  views: count,
  likes: count,
  comments: count,
  observed: z.iso.date(),
});
export type Observation = z.infer<typeof observation>;
export type Entry = { id: string; data: Observation };

export function engagement(o: Observation) {
  return o.views && o.likes != null && o.comments != null ? ((o.likes + o.comments) / o.views) * 100 : null;
}
export function isHome(brand: string) {
  return /^(htg|harry taylor golf)$/i.test(brand.trim());
}

// Keep only the latest observation per link in aggregate views. Cards retain every dated snapshot.
export function latest(entries: Entry[]) {
  const byUrl = new Map<string, Entry>();
  for (const row of entries) {
    const prior = byUrl.get(row.data.url);
    if (!prior || prior.data.observed < row.data.observed) byUrl.set(row.data.url, row);
  }
  return [...byUrl.values()];
}

export function benchmarks(entries: Entry[], brand: string, channel: string) {
  const posts = latest(entries).filter(({ data: o }) => o.channel === channel);
  const rivals = posts.filter(({ data: o }) => !isHome(o.brand) && (!brand || isHome(brand) || o.brand === brand));
  const own = posts.filter(({ data: o }) => isHome(o.brand));
  const pairs = new Set(rivals.map(({ data: o }) => o.product + " · " + o.tactic));
  return [...pairs]
    .map((label) => {
      const summarize = (rows: Entry[]) =>
        compare(rows.filter(({ data: o }) => o.product + " · " + o.tactic === label)).formats[0];
      const them = summarize(rivals);
      const us = summarize(own);
      const delta = them.median != null && us?.median != null ? them.median - us.median : null;
      return { label, them, us, delta, ready: them.measured >= 3 && us?.measured >= 3 };
    })
    .sort((a, b) => Number(b.ready) - Number(a.ready) || (b.delta ?? -Infinity) - (a.delta ?? -Infinity));
}
export function compare(entries: Entry[]) {
  const rows = entries.map(({ data }) => data);
  const groups = (field: "gap" | "tactic") =>
    Array.from(new Set(rows.map((r) => r[field]))).map((label) => {
      const matching = rows.filter((r) => r[field] === label);
      const rates = matching
        .map(engagement)
        .filter((r) => r !== null)
        .sort((a, b) => a - b);
      const middle = Math.floor(rates.length / 2);
      return {
        label,
        n: matching.length,
        measured: rates.length,
        median: rates.length ? (rates[middle] + rates[Math.floor((rates.length - 1) / 2)]) / 2 : null,
      };
    });
  return {
    gaps: groups("gap").sort((a, b) => b.n - a.n),
    formats: groups("tactic").sort((a, b) => (b.median ?? -1) - (a.median ?? -1)),
  };
}

export function experiment(o: Observation) {
  const test =
    "Compare a question opening with a result-first opening. Keep the footage, audience, offer and placement the same. Compare " +
    o.metric.toLowerCase() +
    " after seven days against your last five similar posts.";
  return {
    title: o.hook,
    category: o.channel === "Meta ads" ? "Social ad" : "Organic video",
    product_line: o.product,
    idea: [
      o.hook,
      o.action,
      "Viewer question — " + o.question,
      "Reference — " + o.brand + " · " + o.url,
      "Technique to learn from — " + o.strength,
      test,
    ].join("\n\n"),
    deliverables: "Two 15-second vertical edits with different opening shots.",
    brief: {
      goal: test,
      key_message: o.hook,
      must_include: o.action,
      must_avoid: "Use original HTG footage and wording. Avoid unsupported comparisons and performance promises.",
      format: "9:16 · 15 seconds",
      tone: "Practical, education first",
      placements: o.channel === "Meta ads" ? "Meta video ads" : "Instagram Reels, YouTube Shorts",
    },
  };
}

// Editorial examples are separate from team measurements and never influence rankings.
const base = {
  views: null,
  likes: null,
  comments: null,
  observed: "2026-12-16",
  product: "Wedges",
  metric: metrics[0],
} as const;
export const examples: Observation[] = [
  {
    ...base,
    brand: "Cleveland Golf",
    channel: "YouTube",
    url: "https://www.youtube.com/watch?v=nCI28FlWWcs",
    tactic: "Quick lesson",
    gap: "Proof",
    strength: "The coach starts with a familiar problem in the bunker and connects it to club selection.",
    question: "How can I check a wedge in both fluffy and packed sand?",
    hook: "Same bunker, two lies. What changes?",
    action:
      "Open on the two lies side by side. Have Harry hit from each, mark the first bounce and give viewers a two-ball practice drill.",
  },
  {
    ...base,
    brand: "Callaway Golf",
    channel: "YouTube",
    url: "https://www.youtube.com/watch?v=4u7h2JSudgc",
    tactic: "Quick lesson",
    gap: "Audience fit",
    strength: "A player shares one chipping cue alongside a wedge demonstration.",
    question: "Can a weekend golfer put that kind of cue to work on the first try?",
    hook: "One chip, one cue. Can a weekend golfer repeat it?",
    action:
      "Start with a volunteer’s miss. Have Harry coach one adjustment, then show three uncut attempts toward a towel.",
    metric: metrics[2],
  },
  {
    ...base,
    brand: "Vokey",
    channel: "Website",
    url: "https://www.vokey.com/tools/wedge-selector-tool.aspx",
    tactic: "Fitting guide",
    gap: "Clarity",
    strength: "The selector asks about divots and course conditions to narrow wedge options.",
    question: "What if I don’t know which divot shape to pick?",
    hook: "What does your divot look like from above?",
    action:
      "Film two divots overhead with a ball for scale. Have Harry point out the difference, then send viewers to a short fitting checklist.",
    metric: metrics[1],
  },
  {
    ...base,
    brand: "U.S. Kids Golf",
    product: "Junior Sets",
    channel: "Website",
    url: "https://www.uskidsgolf.com/pages/products-overview",
    tactic: "Fitting guide",
    gap: "Next step",
    strength: "Parents get a starting point based on player height and experience.",
    question: "What should a parent check when a player is between sizes?",
    hook: "Between junior sizes? Try this check before buying.",
    action:
      "Show an adult measuring two junior clubs against a wall chart. Explain the HTG fit check with a coach and link the current sizing guide.",
    metric: metrics[1],
  },
];
