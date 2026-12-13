"use client";

import { Camera, ImagePlus, RotateCw, X } from "lucide-react";
import { type ChangeEvent, type DragEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api-client";
import { PHOTO_TYPES } from "@/lib/upload";
import { useText } from "@/lib/use-language";
import type { Photo, PhotoUploads } from "@/lib/use-photo-uploads";
import { cn } from "@/lib/utils";

interface PhotoUploaderProps {
  label: string;
  optional?: boolean;
  hint?: string;
  uploads: PhotoUploads;
}

export function PhotoUploader({ label, optional, hint, uploads }: PhotoUploaderProps) {
  const t = useText();
  const library = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const [isOver, setIsOver] = useState(false);
  const { photos, max, add } = uploads;
  const isFull = photos.length >= max;

  function pick(event: ChangeEvent<HTMLInputElement>) {
    add(event.target.files ?? []);
    event.target.value = ""; // So that the same photo can be chosen again.
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setIsOver(false);
    if (!isFull) add(event.dataTransfer.files);
  }

  return (
    <fieldset
      onDragOver={(event) => {
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={() => setIsOver(false)}
      onDrop={drop}
      className="min-w-0"
    >
      <legend className="mb-1.5 text-sm font-medium">
        {label}
        {optional && (
          <span className="font-normal text-muted-foreground">
            {" "}
            {t("(optional)", "(ज़रूरी नहीं)")}
          </span>
        )}
      </legend>
      <input
        ref={library}
        type="file"
        accept={PHOTO_TYPES}
        multiple
        onChange={pick}
        aria-label={`${label}: ${t("choose photos", "फ़ोटो चुनें")}`}
        className="hidden"
      />
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={pick}
        aria-label={`${label}: ${t("take a photo", "फ़ोटो लें")}`}
        className="hidden"
      />

      {photos.length > 0 && (
        <ul className="mb-3 grid grid-cols-3 gap-3 sm:grid-cols-5">
          {photos.map((photo, index) => (
            <Thumbnail key={photo.id} photo={photo} number={index + 1} uploads={uploads} />
          ))}
        </ul>
      )}

      {!isFull && (
        <div
          className={cn(
            "flex flex-col items-center gap-3 rounded-xl border border-dashed border-input bg-card px-4 text-center transition-colors",
            photos.length > 0 ? "py-4" : "py-8",
            isOver && "border-foreground bg-secondary",
          )}
        >
          <div className="flex flex-wrap justify-center gap-2.5">
            {/* A laptop's webcam is no use here, so this is for phones and tablets. */}
            <Button
              type="button"
              className="hidden pointer-coarse:inline-flex"
              onClick={() => camera.current?.click()}
            >
              <Camera />
              {t("Take photo", "फ़ोटो लें")}
            </Button>
            <Button type="button" variant="outline" onClick={() => library.current?.click()}>
              <ImagePlus />
              {photos.length > 0 ? t("Add more", "और जोड़ें") : t("Choose photos", "फ़ोटो चुनें")}
            </Button>
          </div>
          {photos.length === 0 && (
            <p className="text-sm leading-5 text-muted-foreground">
              <span className="pointer-coarse:hidden">
                {t("Or drop them here.", "या यहाँ छोड़ें।")}{" "}
              </span>
              {hint ?? t(`Up to ${max}.`, `${max} तक।`)}
            </p>
          )}
        </div>
      )}
    </fieldset>
  );
}

interface ThumbnailProps {
  photo: Photo;
  number: number;
  uploads: PhotoUploads;
}

function Thumbnail({ photo, number, uploads }: ThumbnailProps) {
  const t = useText();
  const isUploading = !photo.key && !photo.error;
  return (
    <li className="min-w-0">
      <div className="relative aspect-square overflow-hidden rounded-lg border bg-secondary">
        {/* A local preview, which next/image cannot optimise. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.preview}
          alt={t(`Photo ${number}`, `फ़ोटो ${number}`)}
          className={cn("size-full object-cover", !photo.key && "opacity-60")}
        />
        <button
          type="button"
          onClick={() => uploads.remove(photo)}
          aria-label={t(`Remove photo ${number}`, `फ़ोटो ${number} हटाएँ`)}
          className="absolute top-1 right-1 flex size-8 items-center justify-center rounded-full border bg-card"
        >
          <X className="size-4" />
        </button>
        {photo.error && (
          <button
            type="button"
            onClick={() => uploads.retry(photo)}
            className="absolute inset-x-1 bottom-1 flex h-8 items-center justify-center gap-1.5 rounded-md bg-card text-xs font-medium"
          >
            <RotateCw className="size-3.5" />
            {t("Retry", "फिर भेजें")}
          </button>
        )}
        {isUploading && (
          <span
            role="progressbar"
            aria-label={t(`Uploading photo ${number}`, `फ़ोटो ${number} जा रही है`)}
            aria-valuenow={Math.round(photo.progress * 100)}
            className="absolute inset-x-0 bottom-0 h-[3px] bg-card"
          >
            <span
              className="block h-full bg-foreground transition-[width] duration-200"
              // Never empty, so that it is clear something has started.
              style={{ width: `${Math.max(8, photo.progress * 100)}%` }}
            />
          </span>
        )}
      </div>
      {photo.error && (
        <p role="alert" className="mt-1.5 text-xs leading-4 text-crimson">
          {errorMessage(photo.error)}
        </p>
      )}
    </li>
  );
}
