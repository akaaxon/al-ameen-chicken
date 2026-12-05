"use client";

import { createContext, useCallback, useContext, useState } from "react";
import { dictionaries, type Lang } from "./dictionary";
import type { Prize } from "./loyalty";

export type { Lang };

// The language lives in a "lang" cookie so the server renders the right
// <html lang dir> on the first load (no flash of the other language).
const LangContext = createContext<{ lang: Lang; setLang: (lang: Lang) => void }>({
  lang: "ar",
  setLang: () => {},
});

export function LangProvider({ initial, children }: { initial: Lang; children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);

  const setLang = useCallback((next: Lang) => {
    document.cookie = `lang=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = next;
    document.documentElement.dir = next === "ar" ? "rtl" : "ltr";
    setLangState(next);
  }, []);

  return <LangContext.Provider value={{ lang, setLang }}>{children}</LangContext.Provider>;
}

export function useLang() {
  const { lang, setLang } = useContext(LangContext);
  return { lang, setLang, t: dictionaries[lang], rtl: lang === "ar" };
}

// Menu content: the main column is the dashboard's, the other language sits
// in its own column. Fall back to the main one when a translation is missing.
type Named = { name: string; name_ar?: string | null; name_en?: string | null };
type Described = { description?: string | null; description_en?: string | null };
type Titled = { title: string; title_ar?: string | null }; // categories and rewards

export const localizedName = (p: Named, lang: Lang) =>
  ((lang === "ar" ? p.name_ar : p.name_en) || p.name).trim();

export const localizedDescription = (p: Described, lang: Lang) =>
  ((lang === "en" ? p.description_en : null) || p.description || "").trim();

export const localizedTitle = (c: Titled, lang: Lang) =>
  ((lang === "ar" ? c.title_ar : null) || c.title).trim();

export function describePrize(prize: Prize, lang: Lang) {
  const t = dictionaries[lang].prize;
  switch (prize.type) {
    case "free_item":
      return t.freeItem(prize.product ? localizedName(prize.product, lang) : t.item);
    case "free_delivery":
      return t.freeDelivery;
    case "discount_percent":
      return t.percentOff(prize.discount_value ?? 0);
    case "discount_fixed":
      return t.amountOff(`$${(prize.discount_value ?? 0).toFixed(2)}`);
  }
}
