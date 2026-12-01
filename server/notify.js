// Sends a short message to the site owner's Telegram chat.
// Needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID; does nothing without them.
// Never throws: a failed notice must not break a payment.
export const notifyOwner = async (env, text) => {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
    });
    return res.ok;
  } catch {
    return false;
  }
};

const money = (cents, currency) =>
  `${(Number(cents || 0) / 100).toFixed(2)} ${String(currency || "usd").toUpperCase()}`;

export const paidMessage = (session, planName) => {
  const email = (session.customer_details && session.customer_details.email) || (session.metadata && session.metadata.email) || "unknown";
  const total = session.amount_total || 0;
  const lines = [
    "💰 New airesume payment",
    `Plan: ${planName}`,
    `Paid: ${money(total, session.currency)}${total === 0 ? " (promo code)" : ""}`,
    `Customer: ${email}`,
    `Session: ${session.id}`,
  ];
  return lines.join("\n");
};

export const refundMessage = (planName, session, amount, currency) =>
  ["↩️ airesume refund — access removed", `Plan: ${planName}`, `Refunded: ${money(amount, currency)}`, `Session: ${session}`].join("\n");
