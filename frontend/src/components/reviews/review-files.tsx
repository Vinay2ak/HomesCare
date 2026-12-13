"use client";

import { useQuery } from "@tanstack/react-query";
import { CirclePlay, ImageOff, ZoomIn, ZoomOut } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { LoadError } from "@/components/page";
import { FILE_KINDS, FileSource } from "@/components/quotes/quote-evidence";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { quoteFilesQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import type { ReviewDetail } from "@/types/api";

/** One large photo or the video, with the others below it, beside the form. */
export function ReviewFiles({ review }: { review: ReviewDetail }) {
  const urls = useQuery(
    quoteFilesQuery(
      review.id,
      review.files.map(({ id }) => id),
    ),
  );
  const kinds = FILE_KINDS.map((kind) => ({
    ...kind,
    file: review.files.find(({ purpose }) => purpose === kind.purpose),
  }));
  const [chosen, setChosen] = useState(kinds.find(({ file }) => file)?.purpose ?? "QUOTE_PHOTO");
  const [isLarge, setIsLarge] = useState(false);
  const shown = kinds.find(({ purpose }) => purpose === chosen) ?? kinds[0];
  const url = shown.file && urls.data?.get(shown.file.id)?.url;
  // Signed addresses last 5 minutes; a review may take longer.
  const refresh = () => void (urls.isStale && urls.refetch());

  if (urls.isError && !urls.data) {
    return <LoadError error={urls.error} onRetry={() => void urls.refetch()} />;
  }
  return (
    <section aria-label="Photos and video" className="rounded-2xl border bg-card p-4 sm:p-5">
      <div className="relative aspect-[4/3] overflow-hidden rounded-lg bg-secondary">
        {!shown.file ? (
          <p className="flex size-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <ImageOff className="size-6" />
            Not added
          </p>
        ) : !url ? (
          <Skeleton className="size-full" />
        ) : chosen === "FAULT_CLIP" ? (
          <video
            key={shown.file.id}
            src={url}
            controls
            playsInline
            onError={refresh}
            className="size-full object-contain"
          />
        ) : (
          <>
            {/* Focusable, so that the arrow keys scroll the enlarged photo. */}
            <div tabIndex={isLarge ? 0 : -1} className="size-full overflow-auto">
              {/* Signed and short-lived, so there is nothing for next/image to keep. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={url}
                alt={shown.title.en}
                onError={refresh}
                className={isLarge ? "w-[250%] max-w-none" : "size-full object-contain"}
              />
            </div>
            <Button
              variant="outline"
              size="icon"
              aria-label={isLarge ? "Show the whole photo" : "Enlarge the photo"}
              className="absolute right-2.5 bottom-2.5"
              onClick={() => setIsLarge(!isLarge)}
            >
              {isLarge ? <ZoomOut /> : <ZoomIn />}
            </Button>
          </>
        )}
      </div>
      <ul className="mt-4 grid grid-cols-3 gap-3">
        {kinds.map(({ purpose, title, file }) => {
          const thumb = file && urls.data?.get(file.id)?.thumb_url;
          return (
            <li key={purpose} className="min-w-0">
              <button
                type="button"
                aria-pressed={purpose === chosen}
                onClick={() => {
                  refresh();
                  setIsLarge(false);
                  setChosen(purpose);
                }}
                className="block w-full rounded-lg text-left"
              >
                <span
                  className={cn(
                    "relative flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg border bg-secondary text-muted-foreground",
                    purpose === chosen && "border-foreground ring-1 ring-foreground",
                  )}
                >
                  {thumb ? (
                    <Image src={thumb} alt="" fill unoptimized className="object-cover" />
                  ) : (
                    !file && <ImageOff className="size-5" />
                  )}
                  {file?.purpose === "FAULT_CLIP" && (
                    <span className="absolute flex size-9 items-center justify-center rounded-full bg-foreground text-background">
                      <CirclePlay className="size-5" />
                    </span>
                  )}
                </span>
                <span className="mt-2 block text-sm leading-5 font-medium">{title.en}</span>
              </button>
              {file ? (
                <FileSource file={file} />
              ) : (
                <p className="mt-0.5 text-sm text-muted-foreground">Not added</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
