"use client";
import { useEffect, useState } from "react";
import { buyPlan, useAuth } from "components/Auth/auth";
import { planLabel } from "components/Auth/SignIn";
import { getPlans, type PlanFacts, type PlanKey } from "components/Tailor/api";

const CONTACT =
  "mailto:contact@airesume.blog?subject=" +
  encodeURIComponent("airesume for our school / organisation") +
  "&body=" +
  encodeURIComponent(
    "Organisation:\nType (school, college, career centre, HR...):\nNumber of seats:\nWhat you would like to use airesume for:\n"
  );

interface Tier {
  key: PlanKey | "free";
  name: string;
  price: (f: PlanFacts) => string;
  per: string;
  blurb: string;
  features: (f: PlanFacts) => string[];
  cta: string;
  badge?: string;
}

const UNLIMITED = (f: PlanFacts) => `Unlimited AI tailoring (fair use: ${f.fairUse} runs a day)`;

// Lowest price first, left to right.
const TIERS: Tier[] = [
  {
    key: "free",
    name: "Free",
    price: () => "$0",
    per: "",
    blurb: "See what AI tailoring does for your resume.",
    features: (f) => [
      `${f.freeRuns} AI tailoring ${f.freeRuns === 1 ? "run" : "runs"} with a Google sign-in`,
      "Edit and preview your tailored resume",
      "Preview is watermarked; download needs a plan",
      "ATS check on airesume.blog stays free",
    ],
    cta: "Start free",
  },
  {
    key: "single",
    name: "One resume",
    price: (f) => `$${f.prices.single}`,
    per: "one-time",
    blurb: "Tailor one resume and download it. No sign-in.",
    features: (f) => [
      "No Google sign-in: pay with your email",
      `${f.passRuns} AI tailoring runs`,
      `PDF and Word downloads for ${f.passDays} days`,
      "Works in this browser; a restore link moves it to another device",
    ],
    cta: "Get one resume",
  },
  {
    key: "sprint",
    name: "30-day sprint",
    price: (f) => `$${f.prices.sprint}`,
    per: "one-time",
    blurb: "For an active month of applications.",
    features: (f) => [
      UNLIMITED(f),
      "Tailor as many resumes as you like",
      "PDF and Word downloads",
      "30 days, no auto-renewal",
    ],
    cta: "Start my sprint",
    badge: "Most popular",
  },
  {
    key: "quarter",
    name: "Quarterly",
    price: (f) => `$${f.prices.quarter}`,
    per: "one-time",
    blurb: "When the search takes longer than a month.",
    features: (f) => [
      UNLIMITED(f),
      "Tailor as many resumes as you like",
      "PDF and Word downloads",
      "90 days, no auto-renewal",
    ],
    cta: "Get 3 months",
  },
  {
    key: "annual",
    name: "Annual",
    price: (f) => `$${f.prices.annual}`,
    per: "one-time",
    blurb: "A full year, for about five sprints' price.",
    features: (f) => [
      UNLIMITED(f),
      "Tailor as many resumes as you like",
      "PDF and Word downloads",
      "365 days, no auto-renewal",
    ],
    cta: "Get a year",
  },
  {
    key: "lifetime",
    name: "Lifetime",
    price: (f) => `$${f.prices.lifetime}`,
    per: "one-time",
    blurb: "Pay once, use it for every job change.",
    features: (f) => [
      UNLIMITED(f),
      "Everything in the annual plan, forever",
      "No time limit",
      `Limited to ${f.lifetimeSeats} seats`,
    ],
    cta: "Get lifetime access",
  },
];

const FALLBACK: PlanFacts = {
  ready: false,
  prices: { single: 9.9, sprint: 19.9, quarter: 39.9, annual: 99, lifetime: 199 },
  freeRuns: 1,
  passRuns: 3,
  passDays: 7,
  fairUse: 30,
  lifetimeSeats: 200,
  lifetimeLeft: 200,
};

export const Pricing = () => {
  const auth = useAuth();
  const [facts, setFacts] = useState<PlanFacts>(FALLBACK);
  const [busy, setBusy] = useState<string>("");
  const [error, setError] = useState("");

  useEffect(() => {
    getPlans()
      .then(setFacts)
      .catch(() => undefined);
  }, []);

  const choose = (key: Tier["key"]) => {
    setError("");
    if (key === "free") {
      window.location.href = "/resume-builder";
      return;
    }
    setBusy(key);
    buyPlan(key).then((err) => {
      setBusy("");
      if (err) setError(err);
    });
  };

  const current = auth.access;
  const hasPlan = current.kind === "plan" || current.kind === "admin";

  return (
    <main className="mx-auto max-w-6xl px-6 pb-20 pt-12">
      <div className="mx-auto max-w-2xl text-center">
        <p className="text-xs font-medium uppercase tracking-widest text-blue-700">Pricing</p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight text-gray-900">
          Tailor your resume for every job
        </h1>
        <p className="mt-4 text-base text-gray-600">
          AI rewrites your resume for the job you paste, adds what you have done but left out,
          and cuts what does not help. Every plan is a one-time payment; nothing renews on its own.
        </p>
        {auth.loaded && planLabel(current) && (
          <p className="mt-4 inline-block rounded-full bg-blue-50 px-4 py-1.5 text-sm text-blue-900">
            Your plan: {planLabel(current)}
          </p>
        )}
      </div>

      {!facts.ready && (
        <p className="mx-auto mt-8 max-w-xl rounded-md bg-amber-50 p-3 text-center text-sm text-amber-900">
          Payments open soon. You can start free today.
        </p>
      )}
      {error && (
        <p className="mx-auto mt-6 max-w-xl text-center text-sm text-red-600" role="alert">
          {error}
        </p>
      )}

      <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {TIERS.map((t) => {
          const soldOut = t.key === "lifetime" && facts.lifetimeLeft <= 0;
          const featured = Boolean(t.badge);
          const disabled =
            Boolean(busy) || soldOut || (t.key !== "free" && !facts.ready) || (t.key === "lifetime" && current.plan === "lifetime");
          return (
            <section
              key={t.key}
              className={`relative flex flex-col rounded-2xl border bg-white p-6 shadow-sm ${
                featured ? "border-blue-500 ring-2 ring-blue-100" : "border-gray-200"
              }`}
            >
              {t.badge && (
                <span className="absolute -top-3 left-6 rounded-full bg-blue-600 px-3 py-0.5 text-xs font-semibold text-white">
                  {t.badge}
                </span>
              )}
              <h2 className="text-lg font-semibold text-gray-900">{t.name}</h2>
              <p className="mt-1 text-sm text-gray-600">{t.blurb}</p>
              <p className="mt-4 flex items-baseline gap-2">
                <span className="text-4xl font-semibold tracking-tight text-gray-900">{t.price(facts)}</span>
                {t.per && <span className="text-sm text-gray-500">{t.per}</span>}
              </p>
              {t.key === "lifetime" && facts.ready && (
                <p className="mt-1 text-xs font-medium text-amber-700">
                  {soldOut ? "Sold out" : `${facts.lifetimeLeft} of ${facts.lifetimeSeats} seats left`}
                </p>
              )}
              <ul className="mt-5 flex flex-1 flex-col gap-2 text-sm text-gray-700">
                {t.features(facts).map((f) => (
                  <li key={f} className="flex gap-2">
                    <span className="text-blue-600" aria-hidden="true">
                      ✓
                    </span>
                    {f}
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => choose(t.key)}
                disabled={disabled}
                className={`mt-6 rounded-full px-5 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                  featured
                    ? "bg-blue-600 text-white hover:bg-blue-700"
                    : "border border-gray-300 text-gray-900 hover:border-gray-900"
                }`}
              >
                {busy === t.key
                  ? "Opening checkout…"
                  : soldOut
                  ? "Sold out"
                  : t.key === "free" && hasPlan
                  ? "Open the editor"
                  : t.cta}
              </button>
            </section>
          );
        })}
      </div>

      <section className="mt-8 flex flex-col items-start justify-between gap-5 rounded-2xl border border-gray-200 bg-gray-50 p-6 md:flex-row md:items-center">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">
            Schools, colleges, career centres and HR teams
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-gray-600">
            Seats for your students or candidates, an admin to manage them, and shared resume
            templates. Priced per seat, per year. Tell us what you need and we will send a quote.
          </p>
        </div>
        <a
          href={CONTACT}
          className="shrink-0 rounded-full bg-gray-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-gray-700"
        >
          Contact us for a quote
        </a>
      </section>

      <div className="mx-auto mt-12 grid max-w-4xl gap-6 text-sm text-gray-600 md:grid-cols-3">
        <div>
          <h3 className="font-semibold text-gray-900">Does anything renew?</h3>
          <p className="mt-1">No. Every plan is paid once. When a time plan ends, it simply stops.</p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">Will AI make things up?</h3>
          <p className="mt-1">
            No. It only rewrites what your resume already says and adds only what you confirm you
            have done. You approve every change.
          </p>
        </div>
        <div>
          <h3 className="font-semibold text-gray-900">How do I pay?</h3>
          <p className="mt-1">
            Card payments are handled by Stripe; we never see your card details. Questions:{" "}
            <a className="underline" href="mailto:contact@airesume.blog">
              contact@airesume.blog
            </a>
            .
          </p>
        </div>
      </div>
    </main>
  );
};
