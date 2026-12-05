import { NextResponse } from "next/server";
import { supabaseChicken } from "@/lib/supabase";
import { cancelPromptFor, formatOrder, keyboardFor, telegram, type Order } from "@/lib/telegram";

export const dynamic = "force-dynamic";

// Telegram calls this when someone taps a button on an order alert. Register it
// once with setWebhook (secret_token = TELEGRAM_WEBHOOK_SECRET). Confirm and
// cancel run the same database functions as the dashboard, so points behave the same.

type CallbackQuery = {
  id: string;
  data?: string;
  from: { first_name?: string };
  message?: { message_id: number; chat: { id: number } };
};

// Errors raised by private.confirm_order / cancel_order, shown as a popup
const ACTION_ERRORS: Record<string, string> = {
  order_not_found: "Order not found.",
  order_not_pending: "This order was already handled.",
  order_already_cancelled: "This order is already cancelled.",
};

export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || req.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Always answer 200 below: Telegram retries anything else.
  try {
    const { callback_query: query } = (await req.json()) as { callback_query?: CallbackQuery };
    if (query) await handleButton(query);
  } catch (error) {
    console.error("Telegram Webhook Error:", (error as Error).message);
  }
  return NextResponse.json({ ok: true });
}

async function handleButton(query: CallbackQuery) {
  const message = query.message;
  const [action, orderId] = (query.data ?? "").split(":");
  // Only buttons in the shop's own chat
  if (!message || String(message.chat.id) !== process.env.TELEGRAM_CHAT_ID || !orderId) {
    return telegram("answerCallbackQuery", { callback_query_id: query.id });
  }
  const target = { chat_id: message.chat.id, message_id: message.message_id };

  if (action === "ask_cancel") {
    await telegram("editMessageReplyMarkup", { ...target, reply_markup: cancelPromptFor(orderId) });
    return telegram("answerCallbackQuery", { callback_query_id: query.id, text: "Cancel this order?" });
  }

  if (action === "back") {
    const { data: order } = await supabaseChicken.from("orders").select("id, status").eq("id", orderId).single();
    if (order) await telegram("editMessageReplyMarkup", { ...target, reply_markup: keyboardFor(order) });
    return telegram("answerCallbackQuery", { callback_query_id: query.id });
  }

  if (action !== "confirm" && action !== "cancel") {
    return telegram("answerCallbackQuery", { callback_query_id: query.id });
  }

  const { data: order, error } = await supabaseChicken.rpc(
    action === "confirm" ? "confirm_order" : "cancel_order",
    { p_order_id: orderId },
  );

  if (error) {
    const known = Object.keys(ACTION_ERRORS).find((code) => error.message.includes(code));
    if (!known) console.error("Telegram Order Action Error:", error.message);

    // Someone else (or the dashboard) got there first: show the order as it is now
    const { data: current } = await supabaseChicken.from("orders").select("*").eq("id", orderId).single();
    if (current) {
      await telegram("editMessageText", {
        ...target,
        text: formatOrder(current as Order),
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: keyboardFor(current),
      });
    }
    return telegram("answerCallbackQuery", {
      callback_query_id: query.id,
      text: known ? ACTION_ERRORS[known] : "Something went wrong, try again.",
      show_alert: true,
    });
  }

  await telegram("editMessageText", {
    ...target,
    text: formatOrder(order as Order, query.from.first_name),
    parse_mode: "HTML",
    disable_web_page_preview: true,
    reply_markup: keyboardFor(order),
  });
  return telegram("answerCallbackQuery", {
    callback_query_id: query.id,
    text: action === "confirm" ? "Order confirmed, points added." : "Order cancelled.",
  });
}
