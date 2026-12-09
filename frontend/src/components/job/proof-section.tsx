"use client";

import { useQuery } from "@tanstack/react-query";
import { BeforeAfterSlider } from "@/components/BeforeAfterSlider";
import { isPhoto, PhotoStrip } from "@/components/job/photo-strip";
import { LoadError } from "@/components/page";
import { Skeleton } from "@/components/ui/skeleton";
import { mediaQuery } from "@/lib/queries";
import type { JobProof } from "@/types/api";

/** "Part" alone, or "Part 1", "Part 2" when there are several. */
const label = (name: string, index: number, count: number) =>
  count > 1 ? `${name} ${index + 1}` : name;

export function ProofSection({ proof, subject }: { proof: JobProof; subject: string }) {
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
    ...parts.map((key, index) => ({ key, label: label("Part", index, parts.length) })),
    ...(bill ? [{ key: bill, label: "Bill" }] : []),
    ...extras.map((key, index) => ({ key, label: label("Photo", index, extras.length) })),
  ];

  return (
    <section aria-label="Photo proof" className="grid gap-4">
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
            subject={pairs.length > 1 ? `${subject}, view ${index + 1}` : subject}
            sizes="(min-width: 1024px) 620px, 100vw"
            className="aspect-[4/3] rounded-2xl border"
            // Signed addresses change, so the image optimiser could not cache them.
            unoptimized
          />
        ))
      )}
      <div className="rounded-2xl border bg-card p-5 sm:p-6">
        <h2 className="text-lg">Spare parts and bill</h2>
        {papers.length === 0 ? (
          <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
            The technician didn&apos;t add photos of parts or a bill.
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
              Technician&apos;s notes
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
