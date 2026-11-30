import { json, error } from "../../../server/lib.js";
import { verifyStripeSignature, grantSession } from "../../../server/billing.js";

// Stripe webhook (checkout.session.completed, checkout.session.async_payment_succeeded):
// grants the purchase even if the buyer closes the tab before returning.
export const onRequestPost = async ({ request, env }) => {
  if (!env.STRIPE_WEBHOOK_SECRET || !env.AIRESUME_KV) return error("not_configured", "Not set up.", 503);
  const payload = await request.text();
  const ok = await verifyStripeSignature(
    payload,
    request.headers.get("stripe-signature"),
    env.STRIPE_WEBHOOK_SECRET
  );
  if (!ok) return error("bad_signature", "Bad signature.", 400);
  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return error("bad_request", "Bad payload.", 400);
  }
  if (
    event.type === "checkout.session.completed" ||
    event.type === "checkout.session.async_payment_succeeded"
  ) {
    await grantSession(env, event.data && event.data.object);
  }
  return json({ received: true });
};
