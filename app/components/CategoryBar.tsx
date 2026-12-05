"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLang } from "@/lib/i18n";

interface Category {
  id: string;
  title: string;
}

interface Props {
  categories: Category[];
  active: string;
  onSelect: (id: string) => void;
}

// One swipeable row on mobile (with edge fades + arrows so it's obvious more
// categories are off-screen); wraps normally on desktop.
export default function CategoryBar({ categories, active, onSelect }: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const { t, rtl } = useLang();
  // "start" is where the row begins: the left in English, the right in Arabic
  const [edges, setEdges] = useState({ start: false, end: false });

  // Track whether there's more to scroll on each side (scrollLeft is 0 to
  // negative in right-to-left, hence abs)
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    const update = () => {
      const scrolled = Math.abs(el.scrollLeft);
      setEdges({
        start: scrolled > 4,
        end: scrolled + el.clientWidth < el.scrollWidth - 4,
      });
    };

    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [categories.length, rtl]);

  // Keep the selected category visible
  useEffect(() => {
    scrollerRef.current
      ?.querySelector<HTMLElement>(`[data-id="${active}"]`)
      ?.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
  }, [active, categories.length]);

  // 1 = toward the end of the row
  const nudge = (direction: 1 | -1) =>
    scrollerRef.current?.scrollBy({
      left: direction * (rtl ? -200 : 200),
      behavior: "smooth",
    });

  return (
    <div className="-mx-6 md:mx-0">
      <div className="relative">
        <div
          ref={scrollerRef}
          className="no-scrollbar flex flex-nowrap md:flex-wrap gap-2 pb-2 px-6 md:px-0 overflow-x-auto md:overflow-visible scroll-smooth"
        >
          {categories.map((cat) => (
            <button
              key={cat.id}
              data-id={cat.id}
              onClick={() => onSelect(cat.id)}
              className={`shrink-0 px-4 md:px-6 py-2 rounded-full text-[10px] font-black uppercase tracking-[0.2em] transition-all whitespace-nowrap border ${
                active === cat.id
                  ? "bg-[#F1B135] text-[#F3494A] border-[#F1B135] shadow-[0_0_20px_rgba(255,68,0,0.3)]"
                  : "bg-neutral-900/50 text-[#F1B135] border-white/5 hover:border-white/20"
              }`}
            >
              {cat.title}
            </button>
          ))}
        </div>

        {/* MOBILE EDGE HINTS */}
        <div
          className={`md:hidden pointer-events-none absolute start-0 top-0 bottom-2 w-14 ltr:bg-gradient-to-r rtl:bg-gradient-to-l from-black via-black/80 to-transparent flex items-center transition-opacity ${
            edges.start ? "opacity-100" : "opacity-0 invisible"
          }`}
        >
          <button
            onClick={() => nudge(-1)}
            aria-label="Scroll categories back"
            className="pointer-events-auto ms-1 w-7 h-7 rounded-full bg-neutral-800 border border-white/10 flex items-center justify-center text-[#F1B135]"
          >
            <ChevronLeft size={16} strokeWidth={3} className="rtl:rotate-180" />
          </button>
        </div>
        <div
          className={`md:hidden pointer-events-none absolute end-0 top-0 bottom-2 w-16 ltr:bg-gradient-to-l rtl:bg-gradient-to-r from-black via-black/80 to-transparent flex items-center justify-end transition-opacity ${
            edges.end ? "opacity-100" : "opacity-0 invisible"
          }`}
        >
          <button
            onClick={() => nudge(1)}
            aria-label="Scroll categories forward"
            className="pointer-events-auto me-1 w-7 h-7 rounded-full bg-neutral-800 border border-white/10 flex items-center justify-center text-[#F1B135] animate-pulse"
          >
            <ChevronRight size={16} strokeWidth={3} className="rtl:rotate-180" />
          </button>
        </div>
      </div>

      {edges.end && !edges.start && (
        <p className="md:hidden px-6 text-[9px] font-bold uppercase tracking-[0.25em] text-neutral-500">
          {t.menu.swipe}
        </p>
      )}
    </div>
  );
}
