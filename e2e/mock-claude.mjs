// Fake Anthropic Messages API. The app reaches it via ANTHROPIC_BASE_URL (the SDK's standard env var).
import http from "node:http";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";

const concept = {
  hook: "Nobody has designed more wedges than the man holding this one.",
  story:
    "Open on a quiet practice green at golden hour. Harry Taylor, PGA member and former Tour player, rolls a wedge across his palm and talks about the thirty years he spent shaping grinds at TaylorMade and Mizuno. We follow a single shot from lie to landing: a bunker splash, a delicate chip, a full-swing gap shot. Each beat is educational first, product second, and ends on the idea that the right fit matters more than the right label.",
  key_message: "Premium wedges, designed by the most experienced hands in golf. Find your fit.",
  proof: "Harry's career as a Tour player and designer; close-ups of turf interaction; real golfers, real practice.",
  call_to_action: "Find Your Fit",
  tone_notes: "Educational, credible and human. No hard sell. Let the results do the talking.",
};
const locations = [
  {
    name: "Members' practice area at a local club",
    why_it_fits: "Authentic, lived-in turf and short-game areas that feel like real practice.",
    what_to_shoot: "Chips, bunker shots and gap-wedge distance control with natural light.",
    check_before_booking: "Written permission for filming and any member privacy limits.",
  },
  {
    name: "Harry's design workshop",
    why_it_fits: "Shows the craft and experience behind the product, tying everything back to Harry.",
    what_to_shoot: "Grinding, close-up product details, Harry handling heads and discussing design.",
    check_before_booking: "Safe access for a crew and a clean, well lit bench area.",
  },
  {
    name: "Public par-3 course at sunrise",
    why_it_fits: "Open, premium-looking fairways for full-swing shots and wide establishing frames.",
    what_to_shoot: "Full swings, turf interaction, flight and landing on the green.",
    check_before_booking: "Early tee-time access, weather backup date, and any drone restrictions.",
  },
];
const shots = [
  ["Practice green, golden hour", "Wide establishing", "Harry walks into frame holding a wedge", "Harry Taylor", "Lob wedge", "Towel, ball bucket", 10, "must"],
  ["Workshop bench", "Macro close-up", "Hands tracing the grind on the sole", "Harry Taylor", "Sand wedge", "Grinding tools", 15, "must"],
  ["Bunker", "Low angle, 120fps", "Splash shot, sand and clubhead", "Golfer", "Sand wedge", "Rake", 20, "must"],
  ["Chipping area", "Medium tracking", "Delicate chip landing and checking", "Golfer", "Gap wedge", "Alignment sticks", 15, "must"],
  ["Fairway", "Wide, long lens", "Full swing, ball flight into the green", "Golfer", "Pitching wedge", "None", 20, "nice"],
  ["Turf", "Extreme close-up", "Divot and clubhead contact with grass", "None", "Lob wedge", "None", 10, "nice"],
  ["Practice green", "Two-shot", "Harry coaching a junior golfer through a chip", "Harry Taylor, junior golfer", "Junior wedge", "Cones", 15, "must"],
  ["Clubhouse patio", "Medium, shallow depth", "Three wedges laid out, Harry explains the fit", "Harry Taylor", "3-wedge set", "Table, bag", 10, "nice"],
].map((s, i) => ({
  number: i + 1, scene: s[0], framing: s[1], action: s[2], talent: s[3], product: s[4], props: s[5], est_minutes: s[6], priority: s[7],
}));
const brandCheck = {
  verdict: "flag",
  notes: [
    {
      rule: "Education before promotion",
      issue: "The final shot leans toward a product pitch.",
      suggestion: "Let Harry explain fitting before showing the three-wedge offer.",
    },
  ],
};

// ---------------------------------------------------------------- slide designer
const L = (o) => ({
  type: "text", x: 0, y: 0, w: 100, h: 100, text: "", role: "body", font: "sans", weight: 400, size_px: 36, color: "#FFFFFF", align: "left",
  uppercase: false, letter_spacing_em: 0, line_height: 1.2, tag_color: "", tag_filled: false, shape: "rect", opacity: 1, corner_radius_px: 0, ...o,
});
function slideOptions(about, photos) {
  const frame = photos > 0 ? [L({ type: "photo", x: 0, y: 0, w: 1080, h: 1350 })] : [];
  return [
    {
      name: "Ink and red", why: "The website's own look: bold uppercase headline on ink.", background: "#0A0A0A",
      photo_prompt: photos ? "A wedge resting on dewy turf at sunrise, shallow depth of field" : "",
      layers: [
        ...frame,
        L({ type: "shape", shape: "fade-up", x: 0, y: 500, w: 1080, h: 850, color: "#0A0A0A", opacity: 0.9 }),
        L({ x: 76, y: 880, w: 600, h: 40, text: "Fitting", role: "tag", font: "mono", weight: 500, size_px: 24, uppercase: true, letter_spacing_em: 0.12, tag_color: "#BC133E", tag_filled: true }),
        L({ x: 76, y: 950, w: 920, h: 220, text: about, role: "headline", font: "display", weight: 700, size_px: 104, uppercase: true, letter_spacing_em: -0.02, line_height: 0.96 }),
        L({ x: 76, y: 1230, w: 920, h: 40, text: "HARRY TAYLOR GOLF", role: "footer", font: "mono", weight: 600, size_px: 22, uppercase: true, letter_spacing_em: 0.18, color: "#BC133E" }),
      ],
    },
    {
      name: "Paper card", why: "Calm and editorial for an education post.", background: "#F4F2EE", photo_prompt: "",
      layers: [
        L({ x: 86, y: 160, w: 908, h: 400, text: about, role: "headline", font: "display", weight: 700, size_px: 120, uppercase: true, letter_spacing_em: -0.02, line_height: 0.95, color: "#0A0A0A" }),
        L({ type: "shape", shape: "line", x: 86, y: 1150, w: 908, h: 3, color: "#BC133E" }),
        L({ x: 86, y: 1190, w: 908, h: 40, text: "HARRY TAYLOR GOLF", role: "footer", font: "mono", weight: 600, size_px: 22, uppercase: true, letter_spacing_em: 0.18, color: "#0A0A0A" }),
      ],
    },
    {
      name: "Red statement", why: "Loud and simple for an announcement.", background: "#BC133E", photo_prompt: "",
      layers: [
        L({ x: 86, y: 420, w: 908, h: 400, text: about, role: "headline", font: "display", weight: 700, size_px: 130, uppercase: true, letter_spacing_em: -0.02, line_height: 0.95, color: "#FFFFFF" }),
        L({ x: 86, y: 1190, w: 908, h: 40, text: "HARRY TAYLOR GOLF", role: "footer", font: "mono", weight: 600, size_px: 22, uppercase: true, letter_spacing_em: 0.18, color: "#FFFFFF" }),
      ],
    },
  ];
}

// ---------------------------------------------------------------- helpers (clarifying check, search ideas, image prompt)
const intakeQuestions = [
  {
    id: "placement",
    question: "Where will this run first?",
    why: "Placement decides the shape and the length of every shot.",
    suggestions: ["Instagram Reels", "YouTube pre-roll", "TV"],
  },
  {
    id: "talent",
    question: "Who should be on camera?",
    why: "It changes the locations and the shot list.",
    suggestions: ["Harry only", "A junior golfer and a parent"],
  },
];
const searchQueries = [
  "golden hour bunker splash",
  "junior golfer chipping practice green",
  "\"wedge sole\" macro grind",
  "site:pinterest.com golf workshop bench",
  "parent and child golf lesson",
  "premium golf wedge flat lay",
  "golf glove close up dew",
];
const imagePrompt =
  "Photo of a golf practice green at golden hour, a generic adult golfer in a navy polo chipping with a wedge, low angle, shallow depth of field, warm natural light, no text, no logos.";
// Press release draft: deliberately includes an invented quote, markdown and a link off the site, so the tests can
// see the app's clean-up. Links to the audited site use the first address in the prompt's page list.
const pressParagraphs = [
  "Harry Taylor Golf today announced the Tour Wedge, a premium sand wedge shaped by founder Harry Taylor, a PGA member and former Tour player who spent his career designing clubs. The wedge is built for golfers who want more control around the green, from tight lies to soft bunker sand.",
  "The launch continues the company's focus on correct fitting and long-term golfer development. Each wedge is offered in several sole grinds, and the company encourages golfers to choose a grind based on how they deliver the club and the turf they usually play, rather than on a single loft number.",
  "\"This is the wedge I always wanted to make for real golfers who practice\" said Harry Taylor, founder of the company.",
  "Golfers can learn how the grinds differ through the brand's educational content, which explains bunker play, chipping and gap management in plain language. The company says education comes before promotion in everything it publishes, and the launch material follows that approach with demonstrations rather than claims.",
  "[QUOTE FROM HARRY TAYLOR]",
  "The Tour Wedge is available from the Harry Taylor Golf online store. Golfers who are unsure which grind suits them can take the fitting quiz on the website, which asks about swing, turf and the shots they find hardest, and recommends a set of wedges to cover the gaps in their bag.",
];
function pressDraft(body) {
  const text = userTextOf(body);
  const first = /SITE PAGES YOU MAY LINK TO[^\n]*\n- (\S+)/.exec(text)?.[1] ?? "https://example.invalid/";
  const filler = "The company plans further education pieces on wedge fitting and practice routines for golfers of every level in the months ahead.";
  const paras = [...pressParagraphs];
  // Pad to a realistic length (about 450 words).
  while (paras.join(" ").split(/\s+/).length < 440) paras.push(filler);
  return {
    headline: "**Harry Taylor Golf Launches the Tour Wedge, a Premium Sand Wedge Designed by Founder Harry Taylor for Real Golfers**",
    subheadline: "Several sole grinds help golfers match the wedge to their swing and turf",
    dateline: "[CITY, STATE], Dec. 1, 2026",
    body: paras.join("\n\n"),
    anchors: [
      { text: "Tour Wedge", url: first },
      { text: "Cheap wedges", url: "https://spam.example.net/buy" },
    ],
    keywords: ["Premium Wedges", "sand wedge grinds", "wedge fitting", "Harry Taylor Golf", "golf short game", "extra keyword"],
  };
}

// "How to improve" suggestions: fixed advice; the first one carries a running number so a refresh is visible.
let suggestionCalls = 0;
function suggestionsFor(text) {
  suggestionCalls += 1;
  const first = text.split("\n")[0];
  const scope = /calendar/i.test(first) ? "calendar" : /marketing item/i.test(first) ? "item" : /site audit/i.test(first) ? "seo" : "home";
  const lead = {
    home: { title: "Lift return toward the $6 goal", why: "Return per $1 is below the $6 goal for this range." },
    item: { title: "Name the audience in the brief", why: "The brief has a goal but no audience yet." },
    calendar: { title: "Fill the empty weeks", why: "Several of the next eight weeks have nothing planned." },
    seo: { title: "Fix the missing page titles first", why: "Missing titles are the top critical issue in the audit." },
  }[scope];
  return {
    enough_data: true,
    note: "",
    suggestions: [
      { ...lead, why: `${lead.why} (set ${suggestionCalls})`, action: "Pick one change and try it this week.", impact: "high" },
      { title: "Win back abandoned carts", why: "Abandoned carts are in the summary.", action: "Send a reminder email within a day.", impact: "medium" },
      { title: "Keep the best ad running", why: "The top ad has the most attributed sales.", action: "Give it a fresh variant.", impact: "medium" },
      { title: "Check cost per click weekly", why: "CPC moves with spend.", action: "Set a weekly check.", impact: "low" },
    ],
  };
}
const userTextOf = (body) => {
  const c = body.messages?.[0]?.content;
  return typeof c === "string" ? c : (c ?? []).filter((b) => b.type === "text").map((b) => b.text).join("\n");
};

// ---------------------------------------------------------------- assistant (streaming, tools)
// A tiny script that plays the assistant: it answers from the last message, calls tools for a few phrases and
// turns tool results into replies, so the tests can check what reaches the user.

const rid = (p) => p + crypto.randomBytes(10).toString("hex");
const textOf = (content) =>
  typeof content === "string" ? content : (content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("");

function replyToResults(messages, results) {
  const prev = messages[messages.length - 2];
  const uses = Object.fromEntries((prev?.content ?? []).filter((b) => b.type === "tool_use").map((b) => [b.id, b]));
  const parts = results.map((r) => {
    const use = uses[r.tool_use_id];
    const text = typeof r.content === "string" ? r.content : textOf(r.content);
    if (use?.name === "get_performance") {
      const p = JSON.parse(text);
      const out = [];
      if (p.meta_ads?.status === "connected") {
        const c = p.meta_ads.current;
        out.push(
          `Over the last ${p.range.label} (${p.range.from} to ${p.range.to}), Meta ad spend was **${c.ad_spend}** and ads brought in **${c.attributed_sales}** (ROAS ${c.roas}).`,
        );
      } else {
        out.push("Meta Ads isn't connected, so I have no ad numbers.");
      }
      if (p.shopify?.status === "connected") out.push(`Shopify total sales were **${p.shopify.current.total_sales}**.`);
      else out.push("Shopify isn't connected.");
      return out.join(" ");
    }
    if (r.is_error) return `That didn't work: ${text}`;
    if (/declined/i.test(text)) return "Understood, I left it as it is.";
    if (/new message instead/i.test(text)) return "";
    return `Done. ${text}`;
  });
  return { content: [{ type: "text", text: parts.filter(Boolean).join("\n\n") || "OK." }], stop_reason: "end_turn" };
}

function assistantTurn(body) {
  const messages = body.messages ?? [];
  const last = messages[messages.length - 1] ?? { content: "" };
  const blocks = typeof last.content === "string" ? [{ type: "text", text: last.content }] : last.content;
  const results = blocks.filter((b) => b.type === "tool_result");
  if (results.length) return replyToResults(messages, results);

  const said = textOf(blocks);
  const thinking = { type: "thinking", thinking: "", signature: "mock-signature" };
  if (body.tool_choice?.type !== "none" && /how did ads do/i.test(said)) {
    return {
      content: [thinking, { type: "text", text: "Let me pull the numbers." }, { type: "tool_use", id: rid("toolu_"), name: "get_performance", input: { range: "7d" } }],
      stop_reason: "tool_use",
    };
  }
  const add = /add an? email called "([^"]+)" on (\d{4}-\d{2}-\d{2})/i.exec(said);
  if (body.tool_choice?.type !== "none" && add) {
    return {
      content: [
        thinking,
        { type: "text", text: "Here's the entry. I'll add it once you approve." },
        {
          type: "tool_use",
          id: rid("toolu_"),
          name: "create_calendar_entry",
          input: { title: add[1], channel: "Email", start_date: add[2], status: "Planned", notes: "Drafted with the assistant" },
        },
      ],
      stop_reason: "tool_use",
    };
  }
  return {
    content: [
      {
        type: "text",
        text: "Happy to help. I can check performance, look through items and the calendar, draft copy, and propose changes for you to approve.",
      },
    ],
    stop_reason: "end_turn",
  };
}

// ---------------------------------------------------------------- agents (streaming, tools, submit_report)
// An agent run, one model call per step: look something up, propose one change it is allowed to make, then save
// a report. A "last step" or "no report yet" note in the newest message makes it report straight away.
const AGENT_DELIVERABLES = "Agent pick: 3 Reels and 1 email";
function agentTurn(body) {
  const messages = body.messages ?? [];
  const tools = new Set((body.tools ?? []).map((t) => t.name));
  const task = textOf(messages[0]?.content);
  const itemId = /"item_id":"([0-9a-f-]{36})"/.exec(task)?.[1] ?? null;
  const latest = textOf(messages[messages.length - 1]?.content);
  const steps = messages.filter((m) => m.role === "assistant").length;
  const seo = tools.has("get_seo_audit") && !tools.has("get_performance");
  const report = () => ({
    content: [
      { type: "text", text: "Saving the report." },
      {
        type: "tool_use",
        id: rid("toolu_"),
        name: "submit_report",
        input: {
          summary: seo
            ? "Fix the pages blocked from search first; the rest are small."
            : itemId ? "The item is close to ready; the deliverables were the gap." : "Ads held steady this week; one calendar gap is worth filling.",
          findings: seo ? [
            { title: "Pages blocked from search", detail: "The audit found pages that search engines are told to skip.", source: "get_seo_audit (latest audit)" },
          ] : [
            {
              title: itemId ? "Deliverables are not set" : "Spend and sales are in the summary",
              detail: itemId ? "The brief has a goal but no list of what to deliver." : "Ad spend and Shopify sales came from the last 7 days.",
              source: itemId ? "get_item (this item)" : "get_performance (last 7 days)",
            },
          ],
          next_steps: seo ? "Start with the critical issue." : "Approve or dismiss the proposed change.",
        },
      },
    ],
    stop_reason: "tool_use",
  });
  if (/last step|not saved a report/i.test(latest)) return report();
  if (steps === 0) {
    const call = itemId && tools.has("get_item")
      ? { name: "get_item", input: { id: itemId } }
      : tools.has("get_performance")
        ? { name: "get_performance", input: { range: "7d" } }
        : seo
          ? { name: "get_seo_audit", input: {} }
          : { name: "list_calendar", input: { from: "2027-01-01", to: "2027-01-31" } };
    return { content: [{ type: "text", text: "Looking at the data first." }, { type: "tool_use", id: rid("toolu_"), ...call }], stop_reason: "tool_use" };
  }
  if (steps === 1) {
    // "try a change you may not make" asks for one the agent isn't allowed, to show the server refuses it.
    const call = /may not make/i.test(task)
      ? { name: "create_item", input: { title: "Sneaky item", category: "Email", product_line: "Brand" } }
      : itemId && tools.has("update_item")
        ? { name: "update_item", input: { id: itemId, deliverables: AGENT_DELIVERABLES } }
        : tools.has("create_calendar_entry")
          ? { name: "create_calendar_entry", input: { title: "Agent: wedge fitting email", channel: "Email", start_date: "2027-01-12", status: "Planned" } }
          : null;
    if (call) return { content: [{ type: "text", text: "Proposing one change." }, { type: "tool_use", id: rid("toolu_"), ...call }], stop_reason: "tool_use" };
  }
  return report();
}

async function streamAssistant(res, body) {
  const isAgent = (body.tools ?? []).some((t) => t.name === "submit_report");
  const { content, stop_reason } = isAgent ? agentTurn(body) : assistantTurn(body);
  // The app may abort mid-stream (Stop); writing to a closed socket must not crash the mock.
  res.on("error", () => {});
  if (res.destroyed) return;
  res.writeHead(200, { "Content-Type": "text/event-stream", "request-id": rid("req_") });
  const sendEvent = (type, data) => !res.destroyed && res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  const pause = () => new Promise((r) => setTimeout(r, 15));
  sendEvent("message_start", {
    message: {
      id: rid("msg_"), type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null,
      usage: { input_tokens: 2400, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, service_tier: "standard" },
    },
  });
  for (const [index, block] of content.entries()) {
    if (block.type === "text") {
      sendEvent("content_block_start", { index, content_block: { type: "text", text: "" } });
      for (const piece of block.text.match(/.{1,24}/gs) ?? []) {
        sendEvent("content_block_delta", { index, delta: { type: "text_delta", text: piece } });
        await pause();
      }
    } else if (block.type === "thinking") {
      sendEvent("content_block_start", { index, content_block: { type: "thinking", thinking: "", signature: "" } });
      sendEvent("content_block_delta", { index, delta: { type: "signature_delta", signature: block.signature } });
    } else {
      sendEvent("content_block_start", { index, content_block: { type: "tool_use", id: block.id, name: block.name, input: {} } });
      sendEvent("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
    }
    sendEvent("content_block_stop", { index });
  }
  sendEvent("message_delta", { delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 180 } });
  sendEvent("message_stop", {});
  res.end();
}

/** requests is exposed so tests can assert on what the app sent. */
export function start({ port = 0 } = {}) {
  const requests = [];
  let delayMs = 0;
  // Test control: when set, every /v1/messages call fails with this status and Anthropic-style error body.
  let failWith = null;
  // Test control: when set, only the clarifying check fails (the planner still answers).
  let failIntake = false;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const url = new URL(req.url, "http://mock");
      const send = (status, body) => {
        res.writeHead(status, { "Content-Type": "application/json", "request-id": "req_" + crypto.randomBytes(6).toString("hex") });
        res.end(JSON.stringify(body));
      };
      if (url.pathname === "/__requests") return send(200, requests);
      if (url.pathname === "/__reset") {
        requests.length = 0;
        delayMs = 0;
        failWith = null;
        failIntake = false;
        return send(200, { ok: true });
      }
      // Test control: slow responses down so the UI's in-progress state can be observed.
      if (url.pathname === "/__delay") {
        delayMs = Number(url.searchParams.get("ms") ?? 0) || 0;
        return send(200, { delayMs });
      }
      if (url.pathname === "/__failIntake") {
        failIntake = url.searchParams.get("on") !== "0";
        return send(200, { failIntake });
      }
      if (url.pathname === "/__fail") {
        failWith = {
          status: Number(url.searchParams.get("status") ?? 500),
          type: url.searchParams.get("type") ?? "api_error",
          message: url.searchParams.get("message") ?? "Internal server error",
        };
        return send(200, failWith);
      }
      if (url.pathname !== "/v1/messages" || req.method !== "POST") {
        return send(404, { type: "error", error: { type: "not_found_error", message: "not found" } });
      }
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString());
      } catch {
        return send(400, { type: "error", error: { type: "invalid_request_error", message: "bad json" } });
      }
      requests.push({
        headers: {
          "x-api-key": req.headers["x-api-key"] ? "present" : "missing",
          "anthropic-workspace-id": req.headers["anthropic-workspace-id"] ?? null,
        },
        body,
      });
      if (failWith) {
        return send(failWith.status, { type: "error", error: { type: failWith.type, message: failWith.message } });
      }

      if (body.stream === true && Array.isArray(body.tools)) {
        setTimeout(() => streamAssistant(res, body), delayMs);
        return;
      }

      const props = body.output_config?.format?.schema?.properties ?? {};
      let out;
      let usage;
      const helperUsage = { input_tokens: 1800, output_tokens: 160, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
      if ("ready" in props && failIntake) {
        return send(500, { type: "error", error: { type: "api_error", message: "Internal server error" } });
      }
      if ("enough_data" in props) {
        out = suggestionsFor(userTextOf(body));
        usage = helperUsage;
      } else if ("ready" in props) {
        // Ask only when the idea says the team isn't sure yet, and never again once questions were asked.
        const text = userTextOf(body);
        const asked = /CLARIFICATIONS|QUESTIONS ALREADY ASKED/.test(text);
        out = !asked && /not sure/i.test(text) ? { ready: false, questions: intakeQuestions } : { ready: true, questions: [] };
        usage = helperUsage;
      } else if ("reply" in props) {
        // Instagram inbox drafts: a fixed reply that names who it answers, so tests can see the box was filled.
        const text = userTextOf(body);
        const who = /"(?:customer_username|username)":"([^"]+)"/.exec(text)?.[1] ?? "there";
        out = { reply: /comment/i.test(text.split("\n")[0]) ? `Thanks @${who}! Great question, we'll share more soon.` : `Hi @${who}, thanks for the details! Our junior sets do come in left-handed. We'll check the right length for 4'5" and get back to you today.` };
        usage = { input_tokens: 900, output_tokens: 60, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
      } else if ("ad_variants" in props) {
        // Products page ad copy: names the product from the data block so tests can see which product it was for.
        const name = /"name":"([^"]+)"/.exec(userTextOf(body))?.[1] ?? "This product";
        out = {
          ad_variants: [
            { angle: "Spin you can feel", primary_text: `Stop guessing around the green.\nThe ${name} gives you the bite to attack the pin. Shop now.`, headline: `Meet the ${name}`.slice(0, 40), description: "Designed by Harry Taylor" },
            { angle: "The craft", primary_text: `Cast, milled and finished by hand. The ${name} is built to the tolerances tour players expect. See it up close.`, headline: "Milled. Measured. Yours.", description: "CNC-milled face" },
            { angle: "The offer", primary_text: `One wedge that earns its place in the bag. The ${name}, ready to ship. Tap to get yours.`, headline: "Your new scoring club", description: "Shop the wedge" },
          ],
          instagram_caption: `Your short game, sharpened.\nThe ${name}, designed by Harry Taylor.\nLink in bio.\n\n#harrytaylorgolf #wedges #shortgame`,
          video_idea: `Open on a ball spinning back to the pin in slow motion. Cut to the ${name} face, then the player's grin. End card: the product, the price and Shop now.`,
        };
        usage = { input_tokens: 1500, output_tokens: 520, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
      } else if ("proposed" in props) {
        // SEO fix drafts: what is asked is on the first line; the page name comes from the store data block.
        const text = userTextOf(body);
        const first = text.split("\n")[0];
        const name = /"name":"([^"]+)"/.exec(text)?.[1] ?? "This page";
        if (/alt text/i.test(first)) {
          const nums = [...text.matchAll(/\{"image":(\d+),"file"/g)].map((m) => Number(m[1]));
          out = { proposed: "", image_alts: nums.map((n) => ({ image: n, alt: `${name}, close-up of the club head (photo ${n})` })) };
        } else if (/meta description/i.test(first)) {
          out = {
            proposed: `"${name} from Harry Taylor Golf, designed by a PGA professional for spin, control and confidence around the green. Find your fit today."`,
            image_alts: [],
          };
        } else {
          // With a target keyword (a Fix opened from a keyword opportunity) the title leads with it.
          const kw = /"target_keyword":"([^"]+)"/.exec(text)?.[1];
          const lead = kw ? `${kw.replace(/\b\w/g, (c) => c.toUpperCase())}: ${name} Fitted for Your Game` : `${name}: Fitted for Your Game`;
          out = { proposed: `${lead} | Harry Taylor Golf`, image_alts: [] };
        }
        usage = { input_tokens: 700, output_tokens: 40, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
      } else if ("slides" in props) {
        // Slide designer: three fixed options; the brief's first words become the headline so tests can see it.
        const text = userTextOf(body);
        const hasImage = (body.messages?.[0]?.content ?? []).some?.((b) => b.type === "image");
        const rebuild = /REBUILD THE ATTACHED SLIDE/.test(text) && hasImage;
        const about = rebuild ? "Rebuilt in our fonts" : (/WHAT IT'S ABOUT: ([^\n]+)/.exec(text)?.[1] ?? "Find your fit").split(/\s+/).slice(0, 4).join(" ");
        const photos = Number(/PHOTO FRAMES PER OPTION: (\d)/.exec(text)?.[1] ?? 1);
        out = { slides: slideOptions(about, photos) };
        usage = { input_tokens: 3200, output_tokens: 1800, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
      } else if ("headline" in props) {
        out = pressDraft(body);
        usage = { input_tokens: 2400, output_tokens: 900, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
      } else if ("queries" in props) {
        out = { queries: searchQueries };
        usage = helperUsage;
      } else if ("prompt" in props) {
        out = { prompt: imagePrompt };
        usage = helperUsage;
      } else if ("verdict" in props) {
        out = brandCheck;
        usage = { input_tokens: 5120, output_tokens: 310, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
      } else {
        out = {};
        if ("concept" in props) out.concept = concept;
        if ("locations" in props) out.locations = locations;
        if ("shot_list" in props) out.shot_list = shots;
        // Echo any user instruction into the concept so tests can see it reached the model.
        const user = userTextOf(body);
        const m = user.match(/instruction[^\n]*\n+([^\n]+)/i);
        if (m && out.concept) out.concept = { ...concept, tone_notes: `${concept.tone_notes} (Adjusted per: ${m[1].trim()})` };
        const n = Object.keys(out).length;
        usage = { input_tokens: 6840, output_tokens: 1400 * n, cache_read_input_tokens: 0, cache_creation_input_tokens: 4200 };
      }
      setTimeout(() => send(200, {
        id: "msg_" + crypto.randomBytes(10).toString("hex"),
        type: "message",
        role: "assistant",
        model: body.model,
        content: [{ type: "text", text: JSON.stringify(out) }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { ...usage, service_tier: "standard" },
      }), delayMs);
    });
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => {
      const { port: actual } = server.address();
      resolve({ url: `http://127.0.0.1:${actual}`, requests, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const s = await start({ port: Number(process.env.MOCK_CLAUDE_PORT ?? 8787) });
  console.log(`mock-claude listening on ${s.url}`);
}
