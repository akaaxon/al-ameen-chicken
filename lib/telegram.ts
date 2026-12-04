// Sends new-order alerts to the shop's Telegram chat through the bot.
// Needs TELEGRAM_BOT_TOKEN (from @BotFather) and TELEGRAM_CHAT_ID (the chat,
// group or channel the bot posts to). Without them, alerts are skipped.

type OrderItem = { name: string; price: number; quantity: number; reward?: boolean };

type Order = {
  order_number: number;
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

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const money = (n: number) => `$${Number(n).toFixed(2)}`;

function formatOrder(o: Order) {
  const lines = [
    `🍗 <b>New order #${o.order_number}</b>`,
    "",
    `👤 ${escape(o.customer_name)}`,
    `📞 <a href="tel:${o.phone}">${o.phone}</a>`,
    `📍 ${escape(o.address)}`,
    "",
    ...o.items.map((i) =>
      `• ${i.quantity} × ${escape(i.name)} — ${i.reward ? "FREE (reward)" : money(i.price * i.quantity)}`,
    ),
    "",
    `Subtotal: ${money(o.subtotal)}`,
    `Delivery: ${Number(o.delivery_fee) > 0 ? money(o.delivery_fee) : "Free"}`,
  ];
  if (Number(o.discount) > 0) lines.push(`Discount: −${money(o.discount)}`);
  lines.push(`<b>Total: ${money(o.total)}</b>`);
  if (o.prize_snapshot?.title) {
    lines.push("", `🎁 Reward: ${escape(o.prize_snapshot.title)} (${o.points_spent} pts)`);
  }
  lines.push("", "Call the customer to confirm.");
  return lines.join("\n");
}

export async function notifyNewOrder(order: Order) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    console.warn("⚠️ Telegram env variables are missing; order alert not sent.");
    return;
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: formatOrder(order),
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) console.error("Telegram Error:", res.status, await res.text());
  } catch (error) {
    console.error("Telegram Error:", (error as Error).message);
  }
}
