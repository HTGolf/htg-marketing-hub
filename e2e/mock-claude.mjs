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

/** requests is exposed so tests can assert on what the app sent. */
export function start({ port = 0 } = {}) {
  const requests = [];
  let delayMs = 0;
  // Test control: when set, every /v1/messages call fails with this status and Anthropic-style error body.
  let failWith = null;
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
        return send(200, { ok: true });
      }
      // Test control: slow responses down so the UI's in-progress state can be observed.
      if (url.pathname === "/__delay") {
        delayMs = Number(url.searchParams.get("ms") ?? 0) || 0;
        return send(200, { delayMs });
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

      const props = body.output_config?.format?.schema?.properties ?? {};
      let out;
      let usage;
      if ("verdict" in props) {
        out = brandCheck;
        usage = { input_tokens: 5120, output_tokens: 310, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
      } else {
        out = {};
        if ("concept" in props) out.concept = concept;
        if ("locations" in props) out.locations = locations;
        if ("shot_list" in props) out.shot_list = shots;
        // Echo any user instruction into the concept so tests can see it reached the model.
        const user = typeof body.messages?.[0]?.content === "string" ? body.messages[0].content : JSON.stringify(body.messages?.[0]?.content);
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
