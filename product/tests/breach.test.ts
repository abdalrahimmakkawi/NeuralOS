import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { screenSignup } from "../ui/breach.ts";
test("signup limits the range lookup and rejects compromised passwords and lookup failures", async () => {
  const input = "Synthetic test phrase";
  const digest = createHash("sha1").update(input).digest("hex").toUpperCase();
  const range =
    (n: number) => async (url: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(
        url,
        "https://api.pwnedpasswords.com/range/" + digest.slice(0, 5),
      );
      assert.equal(init?.credentials, "omit");
      assert.equal(init?.body, undefined);
      assert.equal(new Headers(init?.headers).get("Add-Padding"), "true");
      return new Response(
        ("A".repeat(35) + ":1\r\n").repeat(799) + digest.slice(5) + ":" + n,
      );
    };
  await screenSignup(input, range(0));
  await assert.rejects(screenSignup(input, range(1)), /breach/);
  for (const response of [
    new Response(""),
    new Response("bad"),
    new Response(null, { status: 429 }),
  ])
    await assert.rejects(
      screenSignup(input, async () => response),
      /unavailable/,
    );
  await assert.rejects(
    screenSignup(input, async () => {
      throw Error("timeout");
    }),
    /unavailable/,
  );
});
