import Stripe from "stripe";
import { requireThat, audit, type Plans, type Space, type DB } from "./db.ts";
export function billing(
  db: DB,
  plans: Plans,
  origin: string,
  key?: string,
  signing?: string,
  httpClient?: ReturnType<typeof Stripe.createFetchHttpClient>,
) {
  if (!key && !signing) return;
  requireThat(
    key?.startsWith("sk_test_") && signing?.startsWith("whsec_"),
    500,
    "Only paired test credentials are permitted.",
  );
  const stripe = new Stripe(key!, {
    timeout: 10000,
    maxNetworkRetries: 1,
    ...(httpClient ? { httpClient } : {}),
  });
  return {
    async checkout(s: Space) {
      requireThat(
        !s.paid_until || +new Date(s.paid_until) < Date.now(),
        409,
        "A test subscription already exists.",
      );
      const meta = { workspace: s.id, plan: s.plan };
      const session = await stripe.checkout.sessions.create(
        {
          mode: "subscription",
          success_url: origin + "/",
          cancel_url: origin + "/",
          subscription_data: { metadata: meta },
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: "usd",
                unit_amount: plans[s.plan].cents,
                recurring: { interval: "month" },
                product_data: { name: "NeuralOS " + s.plan + " sandbox" },
              },
            },
          ],
        },
        { idempotencyKey: s.id + "-" + Math.floor(Date.now() / 1800000) },
      );
      requireThat(!session.livemode && session.url);
      return { url: session.url };
    },
    async webhook(body: Buffer, signature: string) {
      const event = stripe.webhooks.constructEvent(body, signature, signing!);
      requireThat(!event.livemode);
      if (
        ![
          "customer.subscription.created",
          "customer.subscription.updated",
          "customer.subscription.deleted",
        ].includes(event.type)
      )
        return;
      const id = event.data.object as { id: string };
      const sub = await stripe.subscriptions.retrieve(id.id);
      const { workspace, plan } = sub.metadata;
      if (!workspace || !(plan === "team" || plan === "individual")) return;
      const item = sub.items.data[0];
      requireThat(
        !sub.livemode &&
          sub.items.data.length === 1 &&
          item.price.unit_amount === plans[plan].cents &&
          item.price.currency === "usd" &&
          item.price.recurring?.interval === "month",
      );
      const until =
        sub.status === "active"
          ? new Date(item.current_period_end * 1000)
          : null;
      await db.tx(null, async (q) => {
        const rows = await q(
          "update neural.spaces set subscription=$2,paid_until=$3 where id=$1 and plan=$4 and (subscription is distinct from $2 or paid_until is distinct from $3) and (subscription is null or subscription=$2 or (paid_until is null or paid_until<now()) and $3 is not null) returning id",
          [workspace, sub.id, until, plan],
        );
        if (rows.length)
          await audit(
            q,
            workspace,
            "stripe-test",
            event.type + " " + sub.status,
          );
      });
    },
  };
}
