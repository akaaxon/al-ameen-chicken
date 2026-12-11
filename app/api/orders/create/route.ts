import { NextResponse, after } from "next/server";
import { supabaseChicken } from "@/lib/supabase";
import { getPoints, normalizePhone } from "@/lib/loyalty-server";
import { DELIVERY_FEE } from "@/lib/loyalty";
import { notifyNewOrder } from "@/lib/telegram";
import { sendOrderToMouvPOS } from "@/lib/mouvpos";

export const dynamic = "force-dynamic";

// Errors raised by private.place_order. Responses carry the code too, which the
// site turns into English or Arabic (lib/dictionary.ts); the text is a fallback.
const ORDER_ERRORS: Record<string, string> = {
  empty_cart: "Your bag is empty.",
  invalid_quantity: "One of the quantities is invalid.",
  item_unavailable: "An item in your bag is no longer available. Please refresh the menu.",
  prize_unavailable: "That reward is no longer available.",
  not_enough_points: "You don't have enough points for that reward.",
};

// Spam guard: max orders per hour from one phone, and from one IP. The IP limit
// is higher because many customers can share one (home Wi-Fi, mobile carriers).
const MAX_PER_PHONE = 3;
const MAX_PER_IP = 10;
const TOO_MANY = "Too many orders in a short time. Please call us to order.";

// Name is optional at checkout. Without one, keep the name this phone used
// before (place_order would otherwise overwrite it with an empty one).
async function nameFor(phone: string, typed: unknown) {
  const name = typeof typed === "string" ? typed.trim() : "";
  if (name) return name;
  const { data } = await supabaseChicken.from("customers").select("name").eq("phone", phone).maybeSingle();
  return data?.name ?? "";
}

async function recentOrders(column: "phone" | "ip", value: string) {
  const { count, error } = await supabaseChicken
    .from("orders")
    .select("id", { count: "exact", head: true })
    .eq(column, value)
    .gte("created_at", new Date(Date.now() - 60 * 60 * 1000).toISOString());
  if (error) throw error;
  return count ?? 0;
}

export async function POST(req: Request) {
  try {
    const { name, phone: rawPhone, address, items, prize_id } = await req.json();
    const phone = normalizePhone(rawPhone);

    if (!phone || typeof address !== "string" || address.trim().length < 4) {
      return NextResponse.json({ error: "Phone and address are required", code: "invalid_input" }, { status: 400 });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return NextResponse.json({ error: ORDER_ERRORS.empty_cart, code: "empty_cart" }, { status: 400 });
    }

    // Vercel puts the client's IP first
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || null;
    const [byPhone, byIp] = await Promise.all([
      recentOrders("phone", phone),
      ip ? recentOrders("ip", ip) : 0,
    ]);
    if (byPhone >= MAX_PER_PHONE || byIp >= MAX_PER_IP) {
      return NextResponse.json({ error: TOO_MANY, code: "too_many" }, { status: 429 });
    }

    const { data: order, error } = await supabaseChicken.rpc("place_order", {
      p_phone: phone,
      p_name: await nameFor(phone, name),
      p_address: address.trim(),
      p_items: (items as { id: unknown; quantity: unknown }[]).map((i) => ({ product_id: String(i.id), quantity: Number(i.quantity) })),
      p_prize_id: prize_id || null,
      p_delivery_fee: DELIVERY_FEE,
    });

    if (error) {
      const known = Object.keys(ORDER_ERRORS).find((code) => error.message.includes(code));
      if (known) return NextResponse.json({ error: ORDER_ERRORS[known], code: known }, { status: 409 });
      throw error;
    }

    if (ip) await supabaseChicken.from("orders").update({ ip }).eq("id", order.id);

    // Alert the shop on Telegram and send the order to MouvPOS after the response
    // is sent, so the customer never waits on either.
    after(() => Promise.all([notifyNewOrder(order), sendOrderToMouvPOS(order)]));

    return NextResponse.json({
      id: order.id, // kept by the browser to check this order's status later
      order_number: order.order_number,
      total: order.total,
      points_earned: order.points_earned,
      points_spent: order.points_spent,
      points_balance: (await getPoints(phone)).points, // earned points are added once the shop confirms
    });
  } catch (error) {
    console.error("Order Create Error:", (error as Error).message);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
