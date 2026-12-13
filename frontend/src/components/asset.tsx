import {
  AirVent,
  CircuitBoard,
  GlassWater,
  Heater,
  type LucideIcon,
  Package,
  ShowerHead,
} from "lucide-react";
import type { Language, Text } from "@/lib/language";
import { cn } from "@/lib/utils";
import type { AssetCategory, AssetHealth } from "@/types/api";

export const CATEGORY: Record<AssetCategory, { label: Text; icon: LucideIcon }> = {
  AC: { label: { en: "Air conditioner", hi: "एयर कंडीशनर" }, icon: AirVent },
  GEYSER: { label: { en: "Geyser", hi: "गीज़र" }, icon: Heater },
  ELECTRICAL_DB: { label: { en: "Electrical board", hi: "बिजली का बोर्ड" }, icon: CircuitBoard },
  PLUMBING: { label: { en: "Plumbing", hi: "प्लंबिंग" }, icon: ShowerHead },
  RO: { label: { en: "Water purifier", hi: "वॉटर प्यूरीफ़ायर" }, icon: GlassWater },
  OTHER: { label: { en: "Appliance", hi: "उपकरण" }, icon: Package },
};

const HEALTH: Record<AssetHealth, { label: Text; dot: string; text: string }> = {
  HEALTHY: { label: { en: "Healthy", hi: "ठीक है" }, dot: "bg-forest", text: "text-forest" },
  SERVICE_DUE: {
    label: { en: "Service due", hi: "सर्विस बाकी" },
    dot: "bg-terracotta",
    text: "text-terracotta",
  },
  NEEDS_REPAIR: {
    label: { en: "Needs repair", hi: "मरम्मत चाहिए" },
    dot: "bg-terracotta",
    text: "text-terracotta",
  },
};

export function AssetHealthLabel({ status }: { status: AssetHealth }) {
  const { label, dot } = HEALTH[status];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-sm">
      <span aria-hidden className={cn("size-1.5 rounded-full", dot)} />
      {label.en}
    </span>
  );
}

export function AssetHealthPill({ status, language }: { status: AssetHealth; language: Language }) {
  const { label, dot, text } = HEALTH[status];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium",
        text,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", dot)} />
      {label[language]}
    </span>
  );
}

/** "Daikin air conditioner", or "Air conditioner" without a brand. */
export function assetName(
  { brand, category }: { brand: string | null; category: AssetCategory },
  language: Language = "en",
) {
  const label = CATEGORY[category].label[language];
  return brand ? `${brand} ${label.toLowerCase()}` : label;
}
