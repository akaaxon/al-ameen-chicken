// Order alerts in the shop's Telegram chat, with Confirm / Cancel buttons so the
// shop never needs the dashboard for orders. Button taps arrive at
// /api/telegram/webhook.
// Needs TELEGRAM_BOT_TOKEN (from @BotFather), TELEGRAM_CHAT_ID (the chat,
// group or channel the bot posts to) and TELEGRAM_WEBHOOK_SECRET (any random
// string, also given to setWebhook). Without them, alerts are skipped.

type OrderItem = { name: string; price: number; quantity: number; reward?: boolean };

export type Order = {
  id: string;
  order_number: number;
  status: string;
  customer_name: string;
  phone: string;
  address: string;
  items: OrderItem[];
  subtotal: number;
  delivery_fee: number;
  discount: number;
  total: number;
  prize_snapshot: { title?: string } | null;
  points_spent: number;
};

type Button = { text: string; callback_data: string };
export type Keyboard = { inline_keyboard: Button[][] };

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const money = (n: number) => `$${Number(n).toFixed(2)}`;

// `handledBy` is the first name of whoever tapped the button, shown on the alert.
export function formatOrder(o: Order, handledBy?: string) {
  const lines = [
    `🍗 <b>New order #${o.order_number}</b>`,
    "",
    `👤 ${o.customer_name ? escape(o.customer_name) : "<i>No name given</i>"}`,
    `📞 <a href="tel:${o.phone}">${o.phone}</a>`,
    `📍 ${escape(o.address)}`,
    "",
    ...o.items.map((i) =>
      `• ${i.quantity} × ${escape(i.name)} — ${i.reward ? "FREE (reward)" : money(i.price * i.quantity)}`,
    ),
    "",
    `Subtotal: ${money(o.subtotal)}`,
  ];
  if (Number(o.discount) > 0) lines.push(`Discount: −${money(o.discount)}`);
  lines.push(`<b>Total: ${money(o.total)}</b>`);
  if (o.prize_snapshot?.title) {
    lines.push("", `🎁 Reward: ${escape(o.prize_snapshot.title)} (${o.points_spent} pts)`);
  }

  const by = handledBy ? ` by ${escape(handledBy)}` : "";
  if (o.status === "pending") lines.push("", "Call the customer, then tap Confirm.");
  else if (o.status === "cancelled") lines.push("", `❌ <b>Cancelled</b>${by}`);
  else lines.push("", `✅ <b>Confirmed</b>${by}`);
  return lines.join("\n");
}

// Button data is "<action>:<order id>" (Telegram allows 64 bytes).
export function keyboardFor(o: Pick<Order, "id" | "status">): Keyboard {
  if (o.status === "pending") {
    return {
      inline_keyboard: [[
        { text: "✅ Confirm", callback_data: `confirm:${o.id}` },
        { text: "❌ Cancel", callback_data: `ask_cancel:${o.id}` },
      ]],
    };
  }
  if (o.status === "cancelled") return { inline_keyboard: [] };
  // Confirmed orders can still be cancelled (fake order found out later)
  return { inline_keyboard: [[{ text: "❌ Cancel order", callback_data: `ask_cancel:${o.id}` }]] };
}

// Second step before cancelling, so a stray tap doesn't cancel an order
export function cancelPromptFor(id: string): Keyboard {
  return {
    inline_keyboard: [[
      { text: "Yes, cancel it", callback_data: `cancel:${id}` },
      { text: "↩ Back", callback_data: `back:${id}` },
    ]],
  };
}

export async function telegram(method: string, body: Record<string, unknown>) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error(`Telegram ${method} Error:`, res.status, await res.text());
  } catch (error) {
    console.error(`Telegram ${method} Error:`, (error as Error).message);
  }
}

export async function notifyNewOrder(order: Order) {
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!process.env.TELEGRAM_BOT_TOKEN || !chatId) {
    console.warn("⚠️ Telegram env variables are missing; order alert not sent.");
    return;
  }

  await telegram("sendMessage", {
    chat_id: chatId,
    text: formatOrder(order),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboardFor(order),
  });
}
