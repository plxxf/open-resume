import { json, error, sameOrigin, getUser, missingConfig, isAdmin } from "../../../server/lib.js";
import { PLANS, stripe, lifetimeLeft } from "../../../server/billing.js";

// Starts a Stripe Checkout for one plan. "single" needs no sign-in (Stripe
// collects the email); the others are tied to the signed-in Google account.
export const onRequestPost = async ({ request, env }) => {
  if (!sameOrigin(request)) return error("forbidden", "Bad origin.", 403);
  if (missingConfig(env, ["STRIPE_SECRET_KEY", "AIRESUME_KV", "SESSION_SECRET"]).length)
    return error("not_configured", "Payments are not set up yet.", 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return error("bad_request", "Bad request.", 400);
  }
  const key = body && body.plan;
  const plan = PLANS[key];
  if (!plan || plan.retired) return error("bad_request", "This plan is not available.", 400);

  const user = await getUser(request, env);
  if (plan.account && !user)
    return error("login_required", "Sign in with Google first, so the plan is saved to your account.", 401);
  if (key === "lifetime" && (await lifetimeLeft(env)) <= 0)
    return error("sold_out", "Lifetime access is sold out.", 409);

  const origin = new URL(request.url).origin;
  const back = typeof body.back === "string" && body.back.startsWith("/") ? body.back : "/resume-builder";
  const params = {
    mode: "payment",
    locale: "en",
    "line_items[0][quantity]": 1,
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": plan.amount,
    "line_items[0][price_data][product_data][name]": `airesume ${plan.name}`,
    // Stripe Managed Payments needs a product tax code: SaaS, personal use.
    "line_items[0][price_data][product_data][tax_code]": "txcd_10103000",
    success_url: `${origin}${back}${back.includes("?") ? "&" : "?"}checkout={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/pricing`,
    allow_promotion_codes: "true",
    "metadata[plan]": key,
    "payment_intent_data[metadata][plan]": key,
  };
  if (plan.account) {
    params["metadata[sub]"] = user.sub;
    params["metadata[email]"] = user.email;
    params.customer_email = user.email;
    params.client_reference_id = user.sub;
  } else {
    params.customer_creation = "always";
  }
  try {
    const session = await stripe(env, "POST", "checkout/sessions", params);
    return json({ url: session.url });
  } catch (e) {
    // The site owner sees Stripe's own reason, to fix the setup.
    if (user && isAdmin(env, user))
      return json({ error: { code: "stripe_error", message: `Stripe: ${e.message}` } }, 500);
    return error("stripe_error", "Payment could not start. Please try again.", 500);
  }
};
