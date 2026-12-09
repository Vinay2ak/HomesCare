"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { CATEGORY } from "@/components/asset";
import { FormError } from "@/components/form";
import { Modal } from "@/components/modal";
import { EmptyState, ListSkeleton, LoadError } from "@/components/page";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import { formatDate } from "@/lib/format";
import { homeWarrantiesQuery } from "@/lib/queries";
import { timeLeft, useNow } from "@/lib/time-left";
import type { HomeWarranty } from "@/types/api";

export function WarrantiesTab({ homeId }: { homeId: string }) {
  const now = useNow();
  const warranties = useQuery(homeWarrantiesQuery(homeId));
  const [claiming, setClaiming] = useState<HomeWarranty | null>(null);

  if (warranties.isPending) return <ListSkeleton rows={2} />;
  if (warranties.isError) {
    return <LoadError error={warranties.error} onRetry={() => void warranties.refetch()} />;
  }
  // The server marks expiry when it is asked; the page may stay open past it.
  const isActive = (item: HomeWarranty) =>
    item.status === "ACTIVE" && timeLeft(item.expires_at, now) !== null;
  const active = warranties.data
    .filter(isActive)
    .sort((a, b) => Date.parse(a.expires_at) - Date.parse(b.expires_at));
  const past = warranties.data.filter((item) => !isActive(item));

  return (
    <>
      {active.length === 0 ? (
        <EmptyState title="No active warranties">
          When you approve a repair, its warranty appears here with the days you have left to use
          it.
        </EmptyState>
      ) : (
        <ul className="grid gap-5 md:grid-cols-2">
          {active.map((warranty) => (
            <ShieldCard
              key={warranty.id}
              warranty={warranty}
              now={now}
              onClaim={() => setClaiming(warranty)}
            />
          ))}
        </ul>
      )}

      {past.length > 0 && (
        <section className="mt-12">
          <h2 className="text-lg">Past warranties</h2>
          <ul className="mt-3.5 divide-y rounded-xl border bg-card">
            {past.map((warranty) => (
              <li key={warranty.id} className="flex items-baseline justify-between gap-4 px-5 py-4">
                <div className="min-w-0">
                  <p className="text-[15px] font-medium wrap-anywhere">{warranty.job_title}</p>
                  <p className="figure mt-1 text-[13px] text-muted-foreground">
                    {warranty.certificate_code}
                  </p>
                </div>
                <p className="shrink-0 text-sm text-muted-foreground">
                  {warranty.status === "CLAIMED"
                    ? "Claimed"
                    : `Ended ${formatDate(warranty.expires_at)}`}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Modal
        open={claiming !== null}
        onOpenChange={(open) => !open && setClaiming(null)}
        title="Claim this warranty?"
        description="Claim it if the same fault has come back. A warranty can be claimed once, and this can't be undone."
      >
        {claiming && <ClaimForm warranty={claiming} onDone={() => setClaiming(null)} />}
      </Modal>
    </>
  );
}

interface ShieldCardProps {
  warranty: HomeWarranty;
  now: number;
  onClaim: () => void;
}

function ShieldCard({ warranty, now, onClaim }: ShieldCardProps) {
  const left = timeLeft(warranty.expires_at, now);
  const remaining = Math.max(0, Date.parse(warranty.expires_at) - now);
  const share = remaining / (Date.parse(warranty.expires_at) - Date.parse(warranty.starts_at));
  const Icon = CATEGORY[warranty.category].icon;
  return (
    <li className="overflow-hidden rounded-2xl border bg-card">
      <div className="flex items-center justify-between gap-4 bg-forest px-5 py-3.5 text-white">
        <p className="flex items-center gap-2 text-sm font-medium">
          <ShieldCheck className="size-5" />
          Warranty Shield
        </p>
        <p className="text-sm">{warranty.duration_days} days</p>
      </div>
      <div className="p-5">
        <div className="flex items-start gap-3">
          <Icon className="mt-0.5 size-5 shrink-0" />
          <h3 className="text-base wrap-anywhere">{warranty.job_title}</h3>
        </div>
        <p className="mt-6">
          <span className="figure text-[40px] leading-none font-medium">{left?.amount ?? 0}</span>{" "}
          <span className="text-[15px] text-muted-foreground">
            {left?.unit ?? "days"} remaining
          </span>
        </p>
        <span aria-hidden className="mt-4 block h-1 overflow-hidden rounded-full bg-secondary">
          <span
            className="block h-full rounded-full bg-forest"
            style={{ width: `${Math.min(1, share) * 100}%` }}
          />
        </span>
        <p className="mt-2.5 text-sm text-muted-foreground">
          Covered until {formatDate(warranty.expires_at)}
        </p>
      </div>
      <div className="flex items-center justify-between gap-4 border-t border-dashed border-input px-5 py-4">
        <div>
          <p className="text-xs text-muted-foreground">Certificate</p>
          <p className="figure mt-0.5 text-sm">{warranty.certificate_code}</p>
        </div>
        <Button variant="outline" onClick={onClaim}>
          Claim Warranty
        </Button>
      </div>
    </li>
  );
}

function ClaimForm({ warranty, onDone }: { warranty: HomeWarranty; onDone: () => void }) {
  const queryClient = useQueryClient();
  const claim = useMutation({
    mutationFn: () =>
      core.post("/warranties/{warranty_id}/claim", { path: { warranty_id: warranty.id } }),
    onSuccess: () => {
      toast.success(`Warranty ${warranty.certificate_code} claimed`);
      onDone();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["homes"] }),
  });
  return (
    <div className="grid gap-4">
      <div className="rounded-xl bg-secondary p-4">
        <p className="font-medium wrap-anywhere">{warranty.job_title}</p>
        <p className="figure mt-1 text-[13px] text-muted-foreground">{warranty.certificate_code}</p>
        <Link
          href={`/jobs/${warranty.job_id}`}
          className="mt-3 inline-block text-sm font-medium underline underline-offset-4"
        >
          See the original repair
        </Link>
      </div>
      <FormError error={claim.error} />
      <Button
        size="lg"
        aria-disabled={claim.isPending}
        onClick={() => !claim.isPending && claim.mutate()}
      >
        {claim.isPending ? "Claiming…" : "Claim Warranty"}
      </Button>
    </div>
  );
}
