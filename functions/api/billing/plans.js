import { json } from "../../../server/lib.js";
import { PLANS, settings, lifetimeLeft } from "../../../server/billing.js";

// Public plan facts for the pricing page.
export const onRequestGet = async ({ env }) => {
  const s = settings(env);
  return json({
    ready: Boolean(env.STRIPE_SECRET_KEY && env.AIRESUME_KV),
    prices: Object.fromEntries(
      Object.entries(PLANS)
        .filter(([, p]) => !p.retired)
        .map(([k, p]) => [k, p.amount / 100])
    ),
    freeRuns: s.freeRuns,
    passRuns: s.passRuns,
    passDays: s.passDays,
    fairUse: s.fairUse,
    lifetimeSeats: s.lifetimeSeats,
    lifetimeLeft: env.AIRESUME_KV ? await lifetimeLeft(env) : s.lifetimeSeats,
  });
};
