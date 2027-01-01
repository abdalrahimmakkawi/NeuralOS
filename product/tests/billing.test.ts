import { test } from "node:test";
import assert from "node:assert/strict";
import Stripe from "stripe";
import { randomBytes } from "node:crypto";
import { billing } from "../server/cloud/billing.ts";
import { plans, type DB } from "../server/cloud/db.ts";

test("billing refuses live credentials, unsigned webhooks and signed live events", async () => {
  const db: DB = {
    async tx() {
      throw Error("No DB calls expected");
    },
  };
  const p = plans({}),
    url = "https://example.test";
  const secret = "whsec_" + randomBytes(28).toString("hex");
  const key = "sk_test_" + randomBytes(28).toString("hex");
  assert.equal(billing(db, p, url), undefined);
  assert.throws(() => billing(db, p, url, key.replace("test", "live"), secret));
  const payments = billing(db, p, url, key, secret)!;
  const payload = JSON.stringify({
    livemode: true,
    type: "customer.subscription.created",
  });
  const header = new Stripe(key).webhooks.generateTestHeaderString({
    payload,
    secret,
  });
  await assert.rejects(payments.webhook(Buffer.from(payload), "unsigned"));
  await assert.rejects(
    payments.webhook(Buffer.from(payload), header),
    /Permission denied/,
  );
});

for (const plan of ["individual", "team"] as const)
  test(
    plan +
      " test checkout metadata and signed subscription activation, replay and cancellation",
    async (t) => {
      const { fixture } = await import("./cloud-fixture.ts");
      const { space, entitled } = await import("../server/cloud/db.ts");
      const { randomUUID } = await import("node:crypto");
      const f = await fixture();
      t.after(() => f.close());
      const owner = randomUUID(),
        id = randomUUID();
      await f.pg.query("insert into auth.users(id) values($1)", [owner]);
      await f.pg.query(
        "insert into neural.spaces(id,owner_id,name,plan,members,trial_until) values($1,$2,'Billing',$4,$3,now()-interval '1 day')",
        [id, owner, { [owner]: { role: "owner" } }, plan],
      );
      const read = () => f.db.tx(owner, (q) => space(q, id));
      const key = "sk_test_" + randomBytes(28).toString("hex");
      const secret = "whsec_" + randomBytes(28).toString("hex");
      const p = plans({});
      let status = "active",
        amount = 1;
      const checkout = "https://checkout.stripe.com/test";
      // Replayed events must return the same subscription period, even across a second boundary.
      const periodEnd = Math.floor(Date.now() / 1000) + 86400;
      const client = Stripe.createFetchHttpClient(async (url, init) => {
        if (String(url).endsWith("/checkout/sessions")) {
          const params = new URLSearchParams(String(init?.body));
          assert.equal(
            params.get("subscription_data[metadata][workspace]"),
            id,
          );
          assert.equal(
            params.get("line_items[0][price_data][unit_amount]"),
            String(p[plan].cents),
          );
          return Response.json({ livemode: false, url: checkout });
        }
        assert.ok(String(url).endsWith("/subscriptions/sub_fixture"));
        return Response.json({
          id: "sub_fixture",
          metadata: { workspace: id, plan },
          livemode: false,
          status,
          items: {
            data: [
              {
                price: {
                  unit_amount: amount,
                  currency: "usd",
                  recurring: { interval: "month" },
                },
                current_period_end: periodEnd,
              },
            ],
          },
        });
      });
      const payment = billing(
        f.db,
        p,
        "https://example.test",
        key,
        secret,
        client,
      )!;
      const initial = await read();
      assert.throws(() => entitled(initial));
      assert.deepEqual(await payment.checkout(initial), { url: checkout });
      const webhook = () => {
        const payload = JSON.stringify({
          type: "customer.subscription.updated",
          livemode: false,
          data: { object: { id: "sub_fixture" } },
        });
        const signature = new Stripe(key).webhooks.generateTestHeaderString({
          payload,
          secret,
        });
        return payment.webhook(Buffer.from(payload), signature);
      };
      await assert.rejects(webhook(), /Permission denied/);
      assert.equal((await read()).paid_until, null);
      amount = p[plan].cents;
      await webhook();
      await webhook();
      entitled(await read());
      assert.equal(
        (
          await f.pg.query(
            "select event from neural.audit where actor='stripe-test'",
          )
        ).rows.length,
        1,
      );
      await assert.rejects(payment.checkout(await read()), /already exists/);
      status = "canceled";
      await webhook();
      const ended = await read();
      assert.throws(() => entitled(ended));
    },
  );
