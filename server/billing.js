import { notifyOwner, paidMessage, refundMessage } from "./notify.js";
// Plans, access and Stripe. Stripe is called over its REST API (no SDK), so
// this runs as-is on Cloudflare Pages Functions.
//
// Access rules
// - Free (signed in): FREE_RUNS AI runs in total per account (default 3).
//   Resumes changed by AI can be downloaded, with an airesume watermark.
// - 30-resume pass ($9.9, no sign-in): a token kept in the browser, with
//   PASS_RUNS AI runs (default 30), valid for PASS_DAYS days (default 365).
// - Lifetime (signed in): AI runs and exports, with a fair-use cap of
//   FAIR_USE_PER_DAY runs a day (default 30).
// - The 30-day sprint is no longer sold; earlier purchases keep working.
// - ADMIN_EMAILS: unlimited, for testing.

import { isAdmin } from "./lib.js";

const DAY = 864e5;

export const PLANS = {
  single: { name: "30-resume pass", amount: 990, account: false },
  sprint: { name: "30-day sprint", amount: 1990, account: true, days: 30, retired: true },
  lifetime: { name: "Lifetime", amount: 15900, account: true, days: null },
};

const num = (v, d) => {
  const n = parseInt(v || "", 10);
  return Number.isFinite(n) && n >= 0 ? n : d;
};
export const settings = (env) => ({
  freeRuns: num(env.FREE_RUNS, 3),
  passRuns: num(env.PASS_RUNS, 30),
  passDays: num(env.PASS_DAYS, 365),
  fairUse: num(env.FAIR_USE_PER_DAY, 30),
  lifetimeSeats: num(env.LIFETIME_SEATS, 200),
  siteFreeCap: num(env.SITE_DAILY_CAP, 300),
  siteAddCap: num(env.SITE_ADD_CAP, 600),
});

const today = () => new Date().toISOString().slice(0, 10);
const kvInt = async (env, key) => parseInt((await env.AIRESUME_KV.get(key)) || "0", 10);
const kvJson = async (env, key) => {
  const v = await env.AIRESUME_KV.get(key);
  try {
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
};

export const getPlan = (env, sub) => kvJson(env, `plan:${sub}`);
export const getPass = (env, token) =>
  token && /^[A-Za-z0-9_-]{20,64}$/.test(token) ? kvJson(env, `pass:${token}`) : null;
export const passFrom = (request) => request.headers.get("x-airesume-pass") || "";

const planActive = (plan) => Boolean(plan && (plan.lifetime || (plan.until && plan.until > Date.now())));

/**
 * What this visitor may do right now.
 * kind: admin | plan | pass | free | none
 */
export const getAccess = async (env, user, passToken) => {
  const s = settings(env);
  if (user && isAdmin(env, user))
    return { kind: "admin", canRun: true, canExport: true, runsLeft: null };

  if (user) {
    const plan = await getPlan(env, user.sub);
    if (planActive(plan)) {
      const usedToday = await kvInt(env, `use:${today()}:${user.sub}`);
      return {
        kind: "plan",
        plan: plan.lifetime ? "lifetime" : plan.plan,
        until: plan.lifetime ? null : plan.until,
        canRun: usedToday < s.fairUse,
        canExport: true,
        runsLeft: null,
        fairUseLeft: Math.max(0, s.fairUse - usedToday),
      };
    }
  }

  const pass = await getPass(env, passToken);
  if (pass && pass.until > Date.now()) {
    return {
      kind: "pass",
      until: pass.until,
      canRun: pass.runs > 0,
      canExport: true,
      runsLeft: pass.runs,
    };
  }

  // Until Stripe is connected nobody can pay, so the old free rules apply:
  // a few runs a day and downloads allowed.
  if (user && !env.STRIPE_SECRET_KEY) {
    const usedToday = await kvInt(env, `use:${today()}:${user.sub}`);
    const perDay = num(env.FREE_PER_DAY, 3);
    return {
      kind: "free",
      prelaunch: true,
      canRun: usedToday < perDay,
      canExport: true,
      runsLeft: Math.max(0, perDay - usedToday),
      freeRuns: perDay,
    };
  }

  if (user) {
    const used = await kvInt(env, `free:${user.sub}`);
    return {
      kind: "free",
      canRun: used < s.freeRuns,
      canExport: true,
      watermark: true,
      runsLeft: Math.max(0, s.freeRuns - used),
      freeRuns: s.freeRuns,
    };
  }
  return { kind: "none", canRun: false, canExport: false, runsLeft: 0 };
};

/** Gives back a run that was counted but produced nothing (the AI call failed). */
export const refundRun = async (env, user, passToken, access) => {
  if (access.kind === "admin") return;
  const down = async (key, opts) => {
    const n = await kvInt(env, key);
    if (n > 0) await env.AIRESUME_KV.put(key, String(n - 1), opts);
  };
  if (access.kind === "plan" || access.prelaunch) {
    await down(`use:${today()}:${user.sub}`, { expirationTtl: 60 * 60 * 48 });
    return;
  }
  if (access.kind === "pass") {
    const pass = await getPass(env, passToken);
    if (pass) {
      pass.runs += 1;
      await env.AIRESUME_KV.put(`pass:${passToken}`, JSON.stringify(pass), {
        expiration: Math.floor(pass.until / 1000) + 30 * 86400,
      });
    }
    return;
  }
  if (access.kind === "free") {
    await down(`free:${user.sub}`);
    await down(`free:${today()}:_all`, { expirationTtl: 60 * 60 * 48 });
  }
};

/**
 * One AI request at a time per account or pass. Stops a script from firing many
 * requests at once before the run counter catches up. Returns false if busy.
 */
export const takeRunLock = async (env, sub) => {
  const key = `lock:${sub}`;
  if (await env.AIRESUME_KV.get(key)) return false;
  await env.AIRESUME_KV.put(key, "1", { expirationTtl: 120 });
  return true;
};
export const dropRunLock = (env, sub) => env.AIRESUME_KV.delete(`lock:${sub}`);

/** Counts one AI tailoring run against whatever allowed it. */
export const consumeRun = async (env, user, passToken, access) => {
  if (access.kind === "admin") return;
  if (access.kind === "plan" || access.prelaunch) {
    const key = `use:${today()}:${user.sub}`;
    await env.AIRESUME_KV.put(key, String((await kvInt(env, key)) + 1), {
      expirationTtl: 60 * 60 * 48,
    });
    return;
  }
  if (access.kind === "pass") {
    const pass = await getPass(env, passToken);
    if (pass) {
      pass.runs = Math.max(0, pass.runs - 1);
      await env.AIRESUME_KV.put(`pass:${passToken}`, JSON.stringify(pass), {
        expiration: Math.floor(pass.until / 1000) + 30 * 86400,
      });
    }
    return;
  }
  if (access.kind === "free") {
    const key = `free:${user.sub}`;
    await env.AIRESUME_KV.put(key, String((await kvInt(env, key)) + 1));
    const all = `free:${today()}:_all`;
    await env.AIRESUME_KV.put(all, String((await kvInt(env, all)) + 1), {
      expirationTtl: 60 * 60 * 48,
    });
  }
};

/** Free runs across the site today, to cap AI spend from free accounts. */
export const freeRunsToday = (env) => kvInt(env, `free:${today()}:_all`);

export const lifetimeLeft = async (env) =>
  Math.max(0, settings(env).lifetimeSeats - (await kvInt(env, "lifetime:sold")));

/** The message and code to show when a run is not allowed. */
export const denyRun = (access, s) => {
  if (access.kind === "plan")
    return ["fair_use", `You have used today's ${s.fairUse} AI runs. Try again tomorrow.`];
  if (access.kind === "pass")
    return ["pass_used", "This pass has no AI runs left. Get another pass or choose a plan to keep tailoring."];
  if (access.kind === "free" && access.prelaunch)
    return ["daily_limit", "You have used today's free AI runs. Try again tomorrow."];
  if (access.kind === "free")
    return [
      "free_quota_used",
      `You have used your ${s.freeRuns} free AI ${s.freeRuns === 1 ? "run" : "runs"}. Get ${s.passRuns} more for $9.9 with no sign-in, or choose a plan.`,
    ];
  return ["login_required", "Sign in with Google for free AI runs, or get a 30-resume pass, to use AI tailoring."];
};

// ---------- Stripe ----------

const form = (obj, prefix = "", out = []) => {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, key, out);
    else out.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return out;
};

export const stripe = async (env, method, path, params) => {
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: params ? form(params).join("&") : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.log("stripe error", res.status, JSON.stringify(data).slice(0, 500));
    const e = new Error((data.error && data.error.message) || "Stripe error");
    e.status = res.status;
    throw e;
  }
  return data;
};

const randomToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/**
 * Grants what a paid Checkout Session bought. Safe to call more than once for
 * the same session (the success page and the webhook both call it).
 * Returns { plan, pass? }.
 */
export const grantSession = async (env, session) => {
  // "no_payment_required": a 100% promotion code brought the total to $0.
  if (!session || !["paid", "no_payment_required"].includes(session.payment_status)) return null;
  const done = await kvJson(env, `paid:${session.id}`);
  if (done) return done;

  const meta = session.metadata || {};
  const planKey = meta.plan;
  const plan = PLANS[planKey];
  if (!plan) return null;
  const s = settings(env);
  let result;

  if (planKey === "single") {
    const token = randomToken();
    const until = Date.now() + s.passDays * DAY;
    await env.AIRESUME_KV.put(
      `pass:${token}`,
      JSON.stringify({
        runs: s.passRuns,
        until,
        email: (session.customer_details && session.customer_details.email) || "",
        session: session.id,
      }),
      { expiration: Math.floor(until / 1000) + 30 * 86400 }
    );
    result = { plan: planKey, pass: token, until };
  } else {
    const sub = meta.sub;
    if (!sub) return null;
    const current = (await getPlan(env, sub)) || {};
    const next = { ...current, email: meta.email || current.email || "" };
    if (planKey === "lifetime") {
      next.lifetime = true;
      next.plan = "lifetime";
      await env.AIRESUME_KV.put("lifetime:sold", String((await kvInt(env, "lifetime:sold")) + 1));
    } else {
      const from = current.until && current.until > Date.now() ? current.until : Date.now();
      next.until = from + plan.days * DAY;
      if (!next.lifetime) next.plan = planKey;
    }
    next.history = [...(current.history || []), { plan: planKey, session: session.id, at: Date.now() }].slice(-20);
    await env.AIRESUME_KV.put(`plan:${sub}`, JSON.stringify(next));
    result = { plan: planKey, until: next.lifetime ? null : next.until };
  }
  await env.AIRESUME_KV.put(`paid:${session.id}`, JSON.stringify(result));
  // Remember what this payment unlocked, so a refund can take it back.
  if (session.payment_intent) {
    await env.AIRESUME_KV.put(
      `pi:${session.payment_intent}`,
      JSON.stringify({
        session: session.id,
        plan: planKey,
        sub: planKey === "single" ? null : meta.sub,
        pass: result.pass || null,
      })
    );
  }
  await notifyOwner(env, paidMessage(session, plan.name || planKey));
  return result;
};

/**
 * Takes back what a refunded payment unlocked. Safe to call more than once.
 * Returns true if something was revoked.
 */
export const revokePayment = async (env, paymentIntentId, refund = {}) => {
  if (!paymentIntentId) return false;
  const link = await kvJson(env, `pi:${paymentIntentId}`);
  if (!link || (await env.AIRESUME_KV.get(`revoked:${link.session}`))) return false;
  if (link.plan === "single" && link.pass) {
    await env.AIRESUME_KV.delete(`pass:${link.pass}`);
  } else if (link.sub) {
    const current = await getPlan(env, link.sub);
    if (current) {
      if (link.plan === "lifetime") {
        current.lifetime = false;
        if (current.plan === "lifetime") current.plan = current.until > Date.now() ? "sprint" : null;
        const sold = await kvInt(env, "lifetime:sold");
        await env.AIRESUME_KV.put("lifetime:sold", String(Math.max(0, sold - 1)));
      } else {
        const days = (PLANS[link.plan] && PLANS[link.plan].days) || 0;
        current.until = Math.max(Date.now(), (current.until || 0) - days * DAY);
        if (current.until <= Date.now()) current.until = Date.now() - 1;
      }
      current.history = [
        ...(current.history || []),
        { refunded: link.plan, session: link.session, at: Date.now() },
      ].slice(-20);
      await env.AIRESUME_KV.put(`plan:${link.sub}`, JSON.stringify(current));
    }
  }
  await env.AIRESUME_KV.put(`revoked:${link.session}`, String(Date.now()));
  await notifyOwner(env, refundMessage((PLANS[link.plan] && PLANS[link.plan].name) || link.plan, link.session, refund.amount, refund.currency));
  return true;
};

/** Verifies a Stripe-Signature header (v1, HMAC-SHA256, 5 minute tolerance). */
export const verifyStripeSignature = async (payload, header, secret) => {
  const parts = Object.fromEntries(
    String(header || "")
      .split(",")
      .map((p) => p.split("="))
      .filter((p) => p.length === 2)
  );
  const t = parts.t;
  const sigs = String(header || "")
    .split(",")
    .filter((p) => p.startsWith("v1="))
    .map((p) => p.slice(3));
  if (!t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return sigs.some((s) => s.length === hex.length && s === hex);
};
