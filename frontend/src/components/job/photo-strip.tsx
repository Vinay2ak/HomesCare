"use client";

import { ChevronLeft, ChevronRight, FileText, X } from "lucide-react";
import Image from "next/image";
import { Dialog } from "radix-ui";
import { useState } from "react";
import { useText } from "@/lib/use-language";
import { useReturnFocus } from "@/lib/use-return-focus";

export interface ProofFile {
  key: string;
  label: string;
  url: string;
}

export const isPhoto = (key: string) => /\.(jpg|png|webp)$/.test(key);

/** Thumbnails that open large. Anything that is not a photo opens in a new tab. */
export function PhotoStrip({ files }: { files: ProofFile[] }) {
  const t = useText();
  const photos = files.filter(({ key }) => isPhoto(key));
  const [open, setOpen] = useState<number | null>(null);
  const tile =
    "relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg border bg-secondary text-muted-foreground";
  return (
    <>
      <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
        {files.map(({ key, label, url }) => (
          <li key={key} className="min-w-0 text-sm text-muted-foreground">
            {isPhoto(key) ? (
              <button
                type="button"
                onClick={() => setOpen(photos.findIndex((photo) => photo.key === key))}
                className="group block w-full rounded-lg text-left"
              >
                <span className={tile}>
                  <Image
                    src={url}
                    alt=""
                    fill
                    unoptimized
                    className="object-cover transition-[scale] duration-300 group-hover:scale-[1.03]"
                  />
                </span>
                <span className="mt-1.5 block">
                  <span className="sr-only">{t("Open photo:", "फ़ोटो खोलें:")} </span>
                  {label}
                </span>
              </button>
            ) : (
              <a href={url} target="_blank" rel="noreferrer" className="block rounded-lg">
                <span className={tile}>
                  <FileText className="size-6" />
                </span>
                <span className="mt-1.5 block">{label}</span>
              </a>
            )}
          </li>
        ))}
      </ul>
      <Lightbox photos={photos} index={open} onChange={setOpen} />
    </>
  );
}

interface LightboxProps {
  photos: ProofFile[];
  index: number | null;
  onChange: (index: number | null) => void;
}

function Lightbox({ photos, index, onChange }: LightboxProps) {
  const t = useText();
  const returnFocus = useReturnFocus();
  const photo = index === null ? undefined : photos[index];
  const step = (by: number) =>
    index !== null && onChange((index + by + photos.length) % photos.length);
  const control =
    "flex size-11 items-center justify-center rounded-full text-background transition-colors hover:bg-background/10 focus-visible:outline-2 focus-visible:outline-background";
  return (
    <Dialog.Root open={photo !== undefined} onOpenChange={(isOpen) => !isOpen && onChange(null)}>
      <Dialog.Portal>
        <Dialog.Content
          {...returnFocus}
          aria-describedby={undefined}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") step(-1);
            if (event.key === "ArrowRight") step(1);
          }}
          className="fixed inset-0 z-50 flex flex-col bg-foreground text-background outline-none data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
        >
          <div className="flex items-center justify-between gap-4 px-5 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3">
            <Dialog.Title className="font-sans text-[15px] font-medium tracking-normal">
              {photo?.label}
            </Dialog.Title>
            <Dialog.Close aria-label={t("Close", "बंद करें")} className={`${control} -mr-2`}>
              <X className="size-5" />
            </Dialog.Close>
          </div>
          {/* A click beside the photo closes it, as people expect. */}
          <div className="relative min-h-0 flex-1" onClick={() => onChange(null)}>
            {photo && (
              // Signed and already loaded by the thumbnail, so there is nothing to optimise.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={photo.key}
                src={photo.url}
                alt={photo.label}
                onClick={(event) => event.stopPropagation()}
                className="absolute inset-0 m-auto max-h-full max-w-full animate-in duration-200 fade-in-0"
              />
            )}
          </div>
          <div className="flex h-[calc(4.5rem+env(safe-area-inset-bottom))] items-center justify-center gap-5 pb-[env(safe-area-inset-bottom)]">
            {photos.length > 1 && index !== null && (
              <>
                <button
                  type="button"
                  aria-label={t("Previous photo", "पिछली फ़ोटो")}
                  onClick={() => step(-1)}
                  className={control}
                >
                  <ChevronLeft className="size-5" />
                </button>
                <span aria-live="polite" className="figure text-sm">
                  {index + 1} / {photos.length}
                </span>
                <button
                  type="button"
                  aria-label={t("Next photo", "अगली फ़ोटो")}
                  onClick={() => step(1)}
                  className={control}
                >
                  <ChevronRight className="size-5" />
                </button>
              </>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
