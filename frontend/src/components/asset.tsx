import {
  AirVent,
  CircuitBoard,
  GlassWater,
  Heater,
  type LucideIcon,
  Package,
  ShowerHead,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AssetCategory, AssetHealth } from "@/types/api";

export const CATEGORY: Record<AssetCategory, { label: string; icon: LucideIcon }> = {
  AC: { label: "Air conditioner", icon: AirVent },
  GEYSER: { label: "Geyser", icon: Heater },
  ELECTRICAL_DB: { label: "Electrical board", icon: CircuitBoard },
  PLUMBING: { label: "Plumbing", icon: ShowerHead },
  RO: { label: "Water purifier", icon: GlassWater },
  OTHER: { label: "Appliance", icon: Package },
};

const HEALTH: Record<AssetHealth, { label: string; dot: string; text: string }> = {
  HEALTHY: { label: "Healthy", dot: "bg-forest", text: "text-forest" },
  SERVICE_DUE: { label: "Service due", dot: "bg-terracotta", text: "text-terracotta" },
  NEEDS_REPAIR: { label: "Needs repair", dot: "bg-terracotta", text: "text-terracotta" },
};

export function AssetHealthLabel({ status }: { status: AssetHealth }) {
  const { label, dot } = HEALTH[status];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-sm">
      <span aria-hidden className={cn("size-1.5 rounded-full", dot)} />
      {label}
    </span>
  );
}

export function AssetHealthPill({ status }: { status: AssetHealth }) {
  const { label, dot, text } = HEALTH[status];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full bg-secondary px-2.5 py-1 text-xs font-medium",
        text,
      )}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", dot)} />
      {label}
    </span>
  );
}

/** "Daikin air conditioner", or "Air conditioner" without a brand. */
export function assetName({ brand, category }: { brand: string | null; category: AssetCategory }) {
  const { label } = CATEGORY[category];
  return brand ? `${brand} ${label.toLowerCase()}` : label;
}
