import { json, error } from "../../../server/lib.js";
import { verifyStripeSignature, grantSession, revokePayment } from "../../../server/billing.js";

// Stripe webhook:
// - checkout.session.completed / checkout.session.async_payment_succeeded grant
//   the purchase even if the buyer closes the tab before returning;
// - charge.refunded takes it back once the payment is fully refunded.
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
  if (event.type === "charge.refunded") {
    const charge = (event.data && event.data.object) || {};
    if (charge.refunded)
      await revokePayment(env, charge.payment_intent, { amount: charge.amount_refunded, currency: charge.currency });
  }
  return json({ received: true });
};
