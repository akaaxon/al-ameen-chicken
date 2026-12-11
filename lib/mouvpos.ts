// Sends each website order to MouvPOS as well, so it shows up there as a new
// online order for the staff to accept. The Telegram alert (lib/telegram.ts)
// is unchanged; this runs next to it.
//
// MouvPOS only takes its own product ids, so each item is matched by name to
// the shop's MouvPOS menu: a product must be named the same in both places.
// MouvPOS prices the order from its own menu, so the note on the order carries
// this site's total, which is what the customer was told to pay.
//
// Needs MOUVPOS_BUSINESS_ID (the shop's id in MouvPOS). MOUVPOS_API_URL is
// only for pointing at another MouvPOS server. Without the id, orders are not
// sent. When an order can't be sent, the shop's Telegram chat is told why.

import { telegram, type Order } from "@/lib/telegram";

type MenuProduct = { id: number; name: string; hasVariants: boolean };

const apiUrl = () => (process.env.MOUVPOS_API_URL?.trim() || "https://mouvpos.com/api").replace(/\/+$/, "");
const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();
const money = (n: number) => `$${Number(n).toFixed(2)}`;

class MouvPOSError extends Error {}

async function call(path: string, init?: RequestInit) {
  const res = await fetch(`${apiUrl()}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new MouvPOSError(`MouvPOS answered ${res.status}: ${body?.error ?? "no reason given"}`);
  return body;
}

// The order's note in MouvPOS: what this site charged, and any free reward,
// since neither is on MouvPOS's own bill.
function noteFor(o: Order) {
  const lines = [`Al-Ameen website order #${o.order_number}.`];
  const parts = [`subtotal ${money(o.subtotal)}`];
  if (Number(o.delivery_fee) > 0) parts.push(`delivery ${money(o.delivery_fee)}`);
  if (Number(o.discount) > 0) parts.push(`discount −${money(o.discount)}`);
  lines.push(`Charge the website total: ${money(o.total)} (${parts.join(", ")}).`);
  const rewards = o.items.filter((i) => i.reward);
  if (rewards.length) lines.push(`FREE reward, also make: ${rewards.map((i) => `${i.quantity} × ${i.name}`).join(", ")}.`);
  else if (o.prize_snapshot?.title) lines.push(`Reward used: ${o.prize_snapshot.title}.`);
  return lines.join(" ").slice(0, 500);
}

async function send(o: Order, businessId: string) {
  const menu: { products: MenuProduct[] } = await call(`/online/${encodeURIComponent(businessId)}/menu`);
  const byName = new Map(menu.products.map((p) => [key(p.name), p]));

  // Rewards are free here but would be charged in MouvPOS: they go in the note.
  const paid = o.items.filter((i) => !i.reward);
  const missing = paid.filter((i) => !byName.has(key(i.name))).map((i) => i.name);
  if (missing.length) throw new MouvPOSError(`Not on the MouvPOS menu (names must match): ${missing.join(", ")}`);
  const withSizes = paid.filter((i) => byName.get(key(i.name))!.hasVariants).map((i) => i.name);
  if (withSizes.length) throw new MouvPOSError(`These have sizes/variants in MouvPOS, which the website doesn't pick: ${withSizes.join(", ")}`);

  return call(`/online/${encodeURIComponent(businessId)}/order`, {
    method: "POST",
    body: JSON.stringify({
      orderType: "delivery",
      paymentMethod: "cash",
      customerName: o.customer_name || "Website customer",
      customerPhone: o.phone,
      customerAddress: o.address,
      notes: noteFor(o),
      items: paid.map((i) => ({ productId: byName.get(key(i.name))!.id, quantity: i.quantity })),
    }),
  }) as Promise<{ orderNumber: string }>;
}

export async function sendOrderToMouvPOS(order: Order) {
  const businessId = process.env.MOUVPOS_BUSINESS_ID?.trim();
  if (!businessId) {
    console.warn("⚠️ MOUVPOS_BUSINESS_ID is missing; order not sent to MouvPOS.");
    return;
  }
  try {
    const placed = await send(order, businessId);
    console.log(`Order #${order.order_number} sent to MouvPOS as ${placed.orderNumber}`);
  } catch (error) {
    const reason = error instanceof MouvPOSError ? error.message : `Could not reach MouvPOS (${(error as Error).message})`;
    console.error(`MouvPOS Error for order #${order.order_number}:`, reason);
    const chatId = process.env.TELEGRAM_CHAT_ID;
    if (chatId) {
      await telegram("sendMessage", {
        chat_id: chatId,
        text: `⚠️ Order #${order.order_number} did NOT reach MouvPOS. Handle it from the Telegram alert.\nReason: ${reason}`,
        disable_web_page_preview: true,
      });
    }
  }
}
