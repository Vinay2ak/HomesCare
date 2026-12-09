"use client";

import { Check, HardHat, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { formatInrBand } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Diagnosis } from "@/types/api";

const percent = (share: number) => `${Math.round(share * 100)}%`;
const section = "border-t px-5 py-6 sm:px-8 sm:py-7";

export function DiagnosisReport({ diagnosis }: { diagnosis: Diagnosis }) {
  const { confidence_score, estimated_cost_band_inr: band, expected_spare_parts } = diagnosis;
  const causes = [...diagnosis.likely_causes].sort((a, b) => b.probability - a.probability);
  return (
    <article aria-label="Scam Shield report" className="rounded-2xl border bg-card">
      <header className="flex items-center justify-between gap-4 px-5 py-4 sm:px-8">
        <p className="flex items-center gap-2 text-[15px] font-medium">
          <ShieldCheck className="size-5" />
          Scam Shield report
        </p>
        {diagnosis.model_used === "mock" && (
          <p className="rounded-full bg-secondary px-2.5 py-1 text-xs font-medium text-muted-foreground">
            Sample data
          </p>
        )}
      </header>

      <section className={section}>
        <h2 className="font-sans text-sm font-normal tracking-normal text-muted-foreground">
          Fair cost, parts and labour
        </h2>
        <p className="figure mt-2 text-[30px] leading-none font-medium sm:text-[42px]">
          {formatInrBand(band.min_inr, band.max_inr)}
        </p>
        <div className="mt-6 flex items-center gap-3 text-sm text-muted-foreground">
          <span id="confidence">Confidence</span>
          <span
            role="meter"
            aria-labelledby="confidence"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(confidence_score * 100)}
            className="h-1 max-w-40 flex-1 rounded-full bg-secondary"
          >
            <span
              className="block h-full rounded-full bg-muted-foreground"
              style={{ width: percent(confidence_score) }}
            />
          </span>
          <span className="figure">{percent(confidence_score)}</span>
        </div>
        <p className="mt-4 text-sm leading-5 text-muted-foreground">{band.disclaimer}</p>
      </section>

      {diagnosis.requires_onsite_inspection && (
        <section className={cn(section, "flex gap-3.5")}>
          <HardHat className="mt-0.5 size-5 shrink-0 text-terracotta" />
          <div>
            <h2 className="font-sans text-[15px] font-medium tracking-normal">
              Have a technician look at it first
            </h2>
            <p className="mt-1 text-[15px] leading-6 text-muted-foreground">
              Photos can&apos;t settle this one. Don&apos;t open the unit yourself, and agree the
              price only after the inspection.
            </p>
          </div>
        </section>
      )}

      <section className={section}>
        <h2 className="text-lg">Likely causes</h2>
        <ol className="mt-5 grid gap-6">
          {causes.map(({ cause, explanation, probability }) => (
            <li key={cause}>
              <p className="flex items-baseline justify-between gap-4 text-[15px] font-medium">
                {cause}
                <span className="figure text-sm font-normal">{percent(probability)}</span>
              </p>
              <span aria-hidden className="mt-2 block h-1.5 rounded-full bg-secondary">
                <span
                  className="block h-full rounded-full bg-foreground"
                  style={{ width: percent(probability) }}
                />
              </span>
              <p className="mt-2 text-sm leading-5 text-muted-foreground">{explanation}</p>
            </li>
          ))}
        </ol>
      </section>

      {expected_spare_parts.length > 0 && (
        <section className={section}>
          <h2 className="text-lg">Spare parts and their usual price</h2>
          <table className="mt-3 w-full text-left text-[15px]">
            <thead className="text-sm text-muted-foreground">
              <tr>
                <th className="py-2 font-normal">Part</th>
                <th className="py-2 pl-4 text-right font-normal">Typical MRP</th>
              </tr>
            </thead>
            <tbody>
              {expected_spare_parts.map((part) => (
                <tr key={part.part_name} className="border-t align-baseline">
                  <td className="py-3">{part.part_name}</td>
                  <td className="figure py-3 pl-4 text-right text-sm whitespace-nowrap">
                    {formatInrBand(part.typical_mrp_min_inr, part.typical_mrp_max_inr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-sm leading-5 text-muted-foreground">
            The MRP is printed on the box. Ask to see it before the part is fitted.
          </p>
        </section>
      )}

      <section className={section}>
        <h2 className="text-lg">Ask your technician</h2>
        <p className="mt-1 text-sm text-muted-foreground">Tick them off while they are with you.</p>
        <ul className="mt-4 grid gap-1">
          {diagnosis.questions_to_ask_technician.map((question) => (
            <Question key={question}>{question}</Question>
          ))}
        </ul>
      </section>
    </article>
  );
}

function Question({ children }: { children: string }) {
  const [asked, setAsked] = useState(false);
  return (
    <li>
      <label className="-mx-2 flex cursor-pointer gap-3 rounded-lg px-2 py-2.5 transition-colors hover:bg-secondary">
        <input
          type="checkbox"
          checked={asked}
          onChange={(event) => setAsked(event.target.checked)}
          className="peer sr-only"
        />
        <span
          aria-hidden
          className={cn(
            "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-[5px] border transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-foreground peer-focus-visible:ring-offset-2",
            asked ? "border-foreground bg-foreground text-background" : "border-input bg-card",
          )}
        >
          {asked && <Check className="size-3.5" />}
        </span>
        <span className={cn("text-[15px] leading-6", asked && "text-muted-foreground")}>
          {children}
        </span>
      </label>
    </li>
  );
}

/** The report's outline, while the photos are being looked at. */
export function DiagnosisSkeleton() {
  return (
    <div role="status" className="rounded-2xl border bg-card">
      <p className="flex items-center gap-2 px-5 py-4 text-[15px] font-medium sm:px-8">
        <ShieldCheck className="size-5" />
        Looking at your photos…
      </p>
      <div className={section}>
        <Skeleton className="h-4 w-44" />
        <Skeleton className="mt-3 h-10 w-72 max-w-full" />
        <Skeleton className="mt-6 h-4 w-56" />
      </div>
      <div className={cn(section, "grid gap-6")}>
        {["w-full", "w-2/3", "w-1/3"].map((width) => (
          <div key={width}>
            <Skeleton className="h-4 w-40" />
            <Skeleton className={cn("mt-2.5 h-1.5", width)} />
            <Skeleton className="mt-2.5 h-4 w-4/5" />
          </div>
        ))}
      </div>
      <div className={cn(section, "grid gap-3")}>
        <Skeleton className="h-5 w-full" />
        <Skeleton className="h-5 w-full" />
      </div>
    </div>
  );
}
