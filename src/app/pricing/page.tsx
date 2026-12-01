import type { Metadata } from "next";
import { Pricing } from "components/Pricing";

export const metadata: Metadata = {
  title: "Pricing",
  description:
    "airesume plans: 3 free AI rewrites, 30 AI resume rewrites for $9.9 with no sign-in, or lifetime access. The ATS check is free. One-time payments, no auto-renewal.",
};

export default function PricingPage() {
  return <Pricing />;
}
