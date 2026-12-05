"use client";

import { Gift } from "lucide-react";
import type { LoyaltyStatus } from "@/lib/loyalty";
import { localizedTitle, useLang } from "@/lib/i18n";

// Points balance and how far the customer is from the closest next reward
export default function PointsProgress({
  loyalty,
  known,
  pointsEarned,
  bare = false,
}: {
  loyalty: LoyaltyStatus;
  known: boolean; // phone entered, so points are this customer's
  pointsEarned: number;
  bare?: boolean;
}) {
  const { lang, t } = useLang();
  const { points, prizes } = loyalty;
  const next = prizes.find((p) => p.points_required > points) ?? null;
  const redeemable = prizes.filter((p) => p.points_required <= points).length;
  const needed = next ? next.points_required - points : 0;
  const pct = (n: number) => `${Math.min(100, (n / (next?.points_required || 1)) * 100)}%`;

  return (
    <div className={bare ? "space-y-3" : "rounded-xl border border-white/10 p-4 space-y-3"}>
      <div className="flex items-baseline justify-between">
        <p className="font-black uppercase flex items-center gap-2">
          <Gift size={16} className="text-[#F3494A]" />
          {known ? t.points.yours : t.points.earn}
        </p>
        <p className="text-2xl font-black">
          {known ? points : `+${pointsEarned}`}
        </p>
      </div>

      {next && (
        <div className="space-y-2">
          {/* current points, plus a lighter segment for what this order adds */}
          <div className="relative h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className="absolute inset-y-0 start-0 bg-[#F3494A]/35"
              style={{ width: pct(points + pointsEarned) }}
            />
            <div
              className="absolute inset-y-0 start-0 bg-[#F3494A]"
              style={{ width: pct(points) }}
            />
          </div>
          <p className="text-sm">
            {pointsEarned >= needed ? (
              <>
                {t.points.unlocks} <span className="font-bold">{localizedTitle(next, lang)}</span>
              </>
            ) : (
              <>
                <span className="font-black text-[#F3494A]">{t.points.morePoints(needed)}</span> {t.points.for}{" "}
                <span className="font-bold">{localizedTitle(next, lang)}</span>
              </>
            )}
          </p>
        </div>
      )}

      <p className="text-xs text-neutral-400">
        {known && pointsEarned > 0 && t.points.withOrder(pointsEarned)}
        {known && redeemable > 0 && !bare && t.points.canRedeem(redeemable)}
        {!known && t.points.enterNumber}
      </p>
    </div>
  );
}
