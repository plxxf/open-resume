import { json, error, sameOrigin, missingConfig } from "../../../server/lib.js";
import { stripe, grantSession } from "../../../server/billing.js";

// Called when the buyer comes back from Stripe (and from a restore link):
// checks the session is paid and grants what it bought. Idempotent.
export const onRequestPost = async ({ request, env }) => {
  if (!sameOrigin(request)) return error("forbidden", "Bad origin.", 403);
  if (missingConfig(env, ["STRIPE_SECRET_KEY", "AIRESUME_KV"]).length)
    return error("not_configured", "Payments are not set up yet.", 503);
  let body;
  try {
    body = await request.json();
  } catch {
    return error("bad_request", "Bad request.", 400);
  }
  const id = String((body && body.session_id) || "");
  if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(id)) return error("bad_request", "Bad session.", 400);
  let session;
  try {
    session = await stripe(env, "GET", `checkout/sessions/${encodeURIComponent(id)}`);
  } catch {
    return error("not_found", "We could not find that payment.", 404);
  }
  if (!["paid", "no_payment_required"].includes(session.payment_status))
    return error("not_paid", "This payment is not complete yet.", 402);
  const result = await grantSession(env, session);
  if (!result) return error("bad_request", "This payment is not for airesume.", 400);
  return json(result);
};
