/**
 * Seedance 2.5 text-to-video example, using Higgsfield's official SDK (@higgsfield/client, v2 API).
 *
 * Run: npm run higgsfield:example
 * Needs HF_CREDENTIALS=<key-id>:<key-secret> in .env.local (git-ignored) or the shell environment.
 * This is a billable request: Higgsfield charges per second of video.
 *
 * The credential is only handed to the SDK. It is never printed, and errors are reported by class and
 * status code only, so a response body can't echo it into the terminal.
 */
import { APIError, HiggsfieldError, TimeoutError, config, higgsfield } from "@higgsfield/client/v2";

const MODEL = "bytedance/seedance-2.5/text-to-video";
const INPUT = {
  prompt: "A cinematic scene at sunset",
  duration: 5,
  resolution: "720p",
  aspect_ratio: "16:9",
};

function fail(message: string): never {
  console.error(`Not generated: ${message}`);
  process.exit(1);
}

async function main() {
  const credentials = (process.env.HF_CREDENTIALS ?? "").trim();
  if (!credentials) fail("HF_CREDENTIALS is not set. Add it to .env.local as <key-id>:<key-secret>.");
  const parts = credentials.split(":");
  if (parts.length !== 2 || !parts[0] || !parts[1]) fail("HF_CREDENTIALS must be <key-id>:<key-secret> (one colon).");

  // Video takes longer than the SDK's 5 minute default polling limit, so allow 15 minutes.
  config({ credentials, pollInterval: 5_000, maxPollTime: 15 * 60_000 });

  console.log(`Submitting ${MODEL}: ${JSON.stringify(INPUT)}`);
  const started = Date.now();
  const result = await higgsfield.subscribe(MODEL, { input: INPUT, withPolling: true });
  const seconds = Math.round((Date.now() - started) / 1000);

  // The SDK's status type lists queued, in_progress, completed, failed and nsfw; "canceled" is a documented
  // request state too, so it is handled even though the type omits it.
  const status = String(result.status);
  const id = result.request_id ? ` (request ${result.request_id})` : "";
  if (status === "completed") {
    const url = result.video?.url;
    if (!url) fail(`the request completed but returned no video URL${id}.`);
    console.log(`Completed in ${seconds}s${id}.`);
    console.log(`Video URL: ${url}`);
    return;
  }
  if (status === "nsfw") fail(`the request was blocked by content moderation${id}. Higgsfield does not charge for it.`);
  if (status === "canceled") fail(`the request was canceled${id}.`);
  if (status === "failed") fail(`the request failed${id}. Higgsfield does not charge for failed requests.`);
  fail(`the request ended with unexpected status "${status}"${id}.`);
}

main().catch((err: unknown) => {
  if (err instanceof TimeoutError) fail("still not finished after 15 minutes. Check the request in the Higgsfield console.");
  if (err instanceof APIError) {
    const code = err.statusCode;
    if (code === 401 || code === 403) {
      fail(`Higgsfield refused the request (HTTP ${code}): the key is wrong or revoked, or the API balance is empty.`);
    }
    fail(`${err.name} from Higgsfield (HTTP ${code ?? "unknown"}).`);
  }
  if (err instanceof HiggsfieldError) fail(`${err.name}: ${err.message}`);
  fail(err instanceof Error ? `${err.name}: ${err.message}` : "unknown error.");
});
