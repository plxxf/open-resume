import type { Metadata } from "next";
import { Pricing } from "components/Pricing";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "airesume plans: start free, tailor one resume for $9.9, or get a 30-day, quarterly, annual or lifetime plan. One-time payments, no auto-renewal.",
};

export default function PricingPage() {
  return <Pricing />;
}
