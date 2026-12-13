"use client";

import { useQuery } from "@tanstack/react-query";
import { BeforeAfterSlider } from "@/components/BeforeAfterSlider";
import { isPhoto, PhotoStrip } from "@/components/job/photo-strip";
import { LoadError } from "@/components/page";
import { Skeleton } from "@/components/ui/skeleton";
import { mediaQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";
import type { JobProof } from "@/types/api";

/** "Part" alone, or "Part 1", "Part 2" when there are several. */
const label = (name: string, index: number, count: number) =>
  count > 1 ? `${name} ${index + 1}` : name;

export function ProofSection({ proof, subject }: { proof: JobProof; subject: string }) {
  const t = useText();
  const before = proof.before_photo_keys;
  const after = proof.after_photo_keys;
  const parts = proof.part_photo_keys;
  const bill = proof.invoice_photo_key;
  const media = useQuery(mediaQuery([...before, ...after, ...parts, ...(bill ? [bill] : [])]));
  const url = (key: string) => media.data?.get(key) ?? "";

  const pairs = before
    .map((key, index) => [key, after[index]])
    .filter((pair) => pair.every((key) => key && isPhoto(key)));
  const paired = new Set(pairs.flat());
  const extras = [...before, ...after].filter((key) => !paired.has(key));
  const papers = [
    ...parts.map((key, index) => ({ key, label: label(t("Part", "पार्ट"), index, parts.length) })),
    ...(bill ? [{ key: bill, label: t("Bill", "बिल") }] : []),
    ...extras.map((key, index) => ({
      key,
      label: label(t("Photo", "फ़ोटो"), index, extras.length),
    })),
  ];

  return (
    <section aria-label={t("Photo proof", "फ़ोटो सबूत")} className="grid gap-4">
      {media.isPending ? (
        <Skeleton className="aspect-[4/3] rounded-2xl" />
      ) : media.isError ? (
        <LoadError error={media.error} onRetry={() => void media.refetch()} />
      ) : (
        pairs.map(([first, second], index) => (
          <BeforeAfterSlider
            key={first}
            before={url(first)}
            after={url(second)}
            subject={
              pairs.length > 1
                ? t(`${subject}, view ${index + 1}`, `${subject}, फ़ोटो ${index + 1}`)
                : subject
            }
            sizes="(min-width: 1024px) 620px, 100vw"
            className="aspect-[4/3] rounded-2xl border"
            // Signed addresses change, so the image optimiser could not cache them.
            unoptimized
          />
        ))
      )}
      <div className="rounded-2xl border bg-card p-5 sm:p-6">
        <h2 className="text-lg">{t("Spare parts and bill", "स्पेयर पार्ट्स और बिल")}</h2>
        {papers.length === 0 ? (
          <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
            {t(
              "The technician didn't add photos of parts or a bill.",
              "टेक्नीशियन ने पार्ट्स या बिल की फ़ोटो नहीं जोड़ी।",
            )}
          </p>
        ) : (
          media.data && (
            <div className="mt-4">
              <PhotoStrip files={papers.map((paper) => ({ ...paper, url: url(paper.key) }))} />
            </div>
          )
        )}
        {proof.notes && (
          <div className="mt-5 border-t pt-5">
            <h3 className="font-sans text-sm font-normal tracking-normal text-muted-foreground">
              {t("Technician's notes", "टेक्नीशियन की बात")}
            </h3>
            <p className="mt-1.5 text-[15px] leading-6 wrap-anywhere whitespace-pre-line">
              {proof.notes}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
