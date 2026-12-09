"use client";

import { Camera, Check, Images, Plus, RotateCw, X } from "lucide-react";
import { type ChangeEvent, useRef } from "react";
import { Button } from "@/components/ui/button";
import { PHOTO_TYPES } from "@/lib/upload";
import type { Photo, PhotoUploads } from "@/lib/use-photo-uploads";
import { cn } from "@/lib/utils";
import { type WorkerText, workerError } from "@/lib/worker-text";

interface PhotoSlotProps {
  text: WorkerText;
  /** On the button, for example "Take BEFORE photo". */
  action: string;
  /** Beside the finished photo, for example "BEFORE photo". */
  label: string;
  uploads: PhotoUploads;
  optional?: boolean;
  /** The one thing to do now. */
  isNext?: boolean;
}

/** One big button that opens the camera, and the photos it took. */
export function PhotoSlot({ text, action, label, uploads, optional, isNext }: PhotoSlotProps) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const { photos, max, add } = uploads;
  const isEmpty = photos.length === 0;

  function pick(event: ChangeEvent<HTMLInputElement>) {
    add(event.target.files ?? []);
    event.target.value = ""; // So that the same photo can be chosen again.
  }

  return (
    <div className="grid gap-2.5">
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={pick}
        aria-label={action}
        className="hidden"
      />
      <input
        ref={gallery}
        type="file"
        accept={PHOTO_TYPES}
        multiple={max > 1}
        onChange={pick}
        aria-label={`${action}: ${text.gallery}`}
        className="hidden"
      />
      {photos.length > 0 && (
        <ul className="grid gap-2.5">
          {photos.map((photo, index) => (
            <PhotoRow
              key={photo.id}
              photo={photo}
              label={label}
              text={text}
              uploads={uploads}
              onAddAnother={
                index === photos.length - 1 && photos.length < max
                  ? () => camera.current?.click()
                  : undefined
              }
            />
          ))}
        </ul>
      )}
      {isEmpty && (
        <div className="flex gap-2.5">
          <Button
            type="button"
            variant={isNext ? "default" : "outline"}
            className="h-14 min-w-0 flex-1 px-3 text-[17px] leading-5 whitespace-normal"
            onClick={() => camera.current?.click()}
          >
            <Camera className="size-6" />
            <span>
              {action}
              {optional && (
                <span className="block text-sm leading-4 font-normal">{text.optional}</span>
              )}
            </span>
          </Button>
          <Button
            type="button"
            variant="outline"
            aria-label={`${action}: ${text.gallery}`}
            className="size-14 p-0"
            onClick={() => gallery.current?.click()}
          >
            <Images className="size-6" />
          </Button>
        </div>
      )}
    </div>
  );
}

interface PhotoRowProps {
  photo: Photo;
  label: string;
  text: WorkerText;
  uploads: PhotoUploads;
  /** Only on the last photo, while there is room for more. */
  onAddAnother?: () => void;
}

function PhotoRow({ photo, label, text, uploads, onAddAnother }: PhotoRowProps) {
  const isSaved = photo.key !== null;
  return (
    <li
      className={cn(
        "relative flex min-h-[72px] items-center gap-3 overflow-hidden rounded-xl border bg-card p-2",
        photo.error && "border-crimson",
      )}
    >
      {photo.preview && (
        // A local preview, which next/image cannot optimise.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo.preview}
          alt=""
          className="size-14 shrink-0 rounded-lg bg-secondary object-cover"
        />
      )}
      <div role="status" className={cn("min-w-0 flex-1", !photo.preview && "pl-2")}>
        <p className="text-base font-medium">{label}</p>
        {photo.error ? (
          <p className="text-[15px] leading-5 text-crimson">{workerError(photo.error, text)}</p>
        ) : isSaved ? (
          <p className="flex items-center gap-1.5 text-[15px] font-medium text-forest">
            <span className="flex size-5 items-center justify-center rounded-full bg-forest text-white">
              <Check className="size-3.5 [stroke-width:2.5]" />
            </span>
            {text.saved}
          </p>
        ) : (
          <p className="text-[15px]">{text.uploading}</p>
        )}
      </div>
      {photo.error && photo.file && (
        <button
          type="button"
          aria-label={text.retry}
          onClick={() => uploads.retry(photo)}
          className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground"
        >
          <RotateCw className="size-6" />
        </button>
      )}
      {isSaved && onAddAnother && (
        <button
          type="button"
          aria-label={`${text.addAnother}: ${label}`}
          onClick={onAddAnother}
          className="flex size-14 shrink-0 items-center justify-center rounded-lg border active:bg-secondary"
        >
          <Plus className="size-6" />
        </button>
      )}
      <button
        type="button"
        aria-label={`${text.remove}: ${label}`}
        onClick={() => uploads.remove(photo)}
        className="flex size-14 shrink-0 items-center justify-center rounded-lg active:bg-secondary"
      >
        <X className="size-6" />
      </button>
      {!isSaved && !photo.error && (
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-secondary">
          <span
            className="block h-full bg-forest transition-[width] duration-200"
            // Never empty, so that it is clear something has started.
            style={{ width: `${Math.max(8, photo.progress * 100)}%` }}
          />
        </span>
      )}
    </li>
  );
}
