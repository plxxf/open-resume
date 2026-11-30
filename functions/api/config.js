import { json } from "../../server/lib.js";
import { settings } from "../../server/billing.js";

// Public settings the page needs. No secrets here.
export const onRequestGet = ({ env }) =>
  json({
    googleClientId: env.GOOGLE_CLIENT_ID || "",
    freeRuns: settings(env).freeRuns,
    paymentsReady: Boolean(env.STRIPE_SECRET_KEY),
    aiReady: Boolean(
      env.OPENAI_API_KEY && env.GOOGLE_CLIENT_ID && env.SESSION_SECRET && env.AIRESUME_KV
    ),
  });
