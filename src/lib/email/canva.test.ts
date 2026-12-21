import { afterEach, expect, it, vi } from "vitest";
import { GET, POST, DELETE } from "@/app/api/email/canva/route";

const local = vi.hoisted(() => ({ cookie: "", user: "editor" }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => ({ value: local.cookie }),
    set: (_: string, value: string) => {
      local.cookie = value;
    },
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ requireUser: async () => ({ user: { id: local.user } }) }));
const url = "https://hub.test/api/email/canva";
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("binds Canva sign-in to the editor and only imports the requested page from Canva", async () => {
  vi.stubEnv("CANVA_CLIENT_ID", "test");
  vi.stubEnv("CANVA_CLIENT_SECRET", "test-secret");
  vi.stubEnv("CANVA_SESSION_SECRET", "a".repeat(50));
  vi.stubEnv("EMAIL_PUBLIC_URL", "https://hub.test");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const init = await GET(new Request(url + "?connect=1"));
  const params = new URL(init.headers.get("location")!).searchParams;
  expect(params.get("redirect_uri")).toBe(url);
  expect(params.get("code_challenge")).toBeTruthy();
  expect((await GET(new Request(url + "?state=bad&code=test"))).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(Response.json({ access_token: "fake-canva-token", expires_in: 3600 }));
  expect((await GET(new Request(url + "?state=" + params.get("state") + "&code=test"))).status).toBe(200);
  expect(local.cookie).not.toContain("fake-canva-token");
  local.user = "different";
  expect((await GET(new Request(url))).status).toBe(401);
  local.user = "editor";
  const request = () => new Request(url, { method: "POST", body: JSON.stringify({ id: "abc", page: 2 }) });
  fetch.mockResolvedValueOnce(Response.json({ job: { status: "success", urls: ["https://other.test/private"] } }));
  expect((await POST(request())).status).toBe(502);
  expect(fetch).toHaveBeenCalledTimes(2);
  fetch.mockResolvedValueOnce(
    Response.json({ job: { status: "success", urls: ["https://export-download.canva.com/file"] } }),
  );
  fetch.mockResolvedValueOnce(new Response("sample", { headers: { "content-type": "image/png" } }));
  expect(await (await POST(request())).text()).toBe("sample");
  expect(JSON.parse(fetch.mock.calls[2][1].body).format.pages).toEqual([2]);
  expect(fetch.mock.calls[3][1].headers).toBeUndefined();
  await DELETE(new Request(url, { method: "DELETE" }));
  expect((await GET(new Request(url))).status).toBe(401);
});
