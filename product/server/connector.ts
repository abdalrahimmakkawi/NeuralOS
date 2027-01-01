import { boundedJSON } from "./response.ts";
// Run only on the user's machine. No listener, dynamic host, redirects or tools.
import { z } from "zod";
const origin = new URL(process.env.NEURALOS_ORIGIN ?? "");
const key = z.string().min(40).parse(process.env.NEURALOS_CONNECTOR_TOKEN);
if (origin.protocol !== "https:" || origin.username || origin.password)
  throw Error("Set a trusted HTTPS origin.");
const allowed = z.string().min(1).parse(process.env.OLLAMA_MODEL);
async function post(url: string, body: unknown, remote: boolean) {
  const r = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(remote ? 12000 : 41000),
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      ...(remote ? { Authorization: "Bearer " + key } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw Error("Request failed");
  return await boundedJSON(r);
}
const cloud = (body: unknown) => post(origin.origin + "/connector", body, true);
for (;;) {
  try {
    const next = await cloud({ action: "poll" });
    if (next) {
      const { id, request } = z
        .object({
          id: z.uuid(),
          request: z.object({
            model: z.literal(allowed),
            system: z.string().max(32000),
            data: z.string().max(32000),
          }),
        })
        .parse(next);
      const response = await post(
        "http://127.0.0.1:11434/api/chat",
        {
          model: allowed,
          stream: false,
          format: "json",
          options: { num_ctx: 8192, num_predict: 3000, temperature: 0 },
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.data },
          ],
        },
        false,
      );
      const result = z
        .object({ message: z.object({ content: z.string().max(60000) }) })
        .parse(response);
      await cloud({
        action: "complete",
        id,
        answer: JSON.parse(result.message.content),
      });
    }
  } catch {
    console.error(
      "Connector request failed. Check pairing, local model and connectivity.",
    );
  }
  await new Promise((r) => setTimeout(r, 2500));
}
