"use client";

import { Camera as CameraIcon, Check, Images, RotateCw, Video, X } from "lucide-react";
import { type ChangeEvent, useRef, useState } from "react";
import { Camera } from "@/components/quote-guest/camera";
import { Button } from "@/components/ui/button";
import { ai } from "@/lib/api-client";
import { shrinkPhoto } from "@/lib/quote-photo";
import { errorCodeOf, quoteErrorText, type QuoteText } from "@/lib/quote-text";
import type { Sending } from "@/lib/use-quote-uploads";
import { cn } from "@/lib/utils";
import type { QuoteFilePurpose, QuoteUpload } from "@/types/api";

const MAX_CLIP_BYTES = 30 * 1024 * 1024;

interface FileSlotProps {
  purpose: QuoteFilePurpose;
  /** On the button, for example "Record a video". */
  action: string;
  /** Beside the finished file, for example "Video of the fault". */
  label: string;
  text: QuoteText;
  language: string;
  deviceKey: string;
  upload: QuoteUpload | undefined;
  sending: Sending | undefined;
  /** The one thing to do now. */
  isNext: boolean;
  onFile: (purpose: QuoteFilePurpose, file: Blob, code: string | null) => void;
  onRetry: (purpose: QuoteFilePurpose) => void;
  onRemove: (id: string) => Promise<void>;
}

/** One photo or clip: taken with the page's own camera, or chosen from the gallery. */
export function FileSlot(props: FileSlotProps) {
  const { purpose, label, text, upload, sending } = props;
  const [problem, setProblem] = useState<string | null>(null);

  async function remove(id: string) {
    setProblem(null);
    try {
      await props.onRemove(id);
    } catch (error) {
      setProblem(quoteErrorText(errorCodeOf(error), text));
    }
  }

  if (sending?.errorCode === "UPLOAD_FAILED" || sending?.errorCode === "NETWORK_ERROR") {
    return (
      <FileRow label={label}>
        <p className="text-[15px] leading-5 text-terracotta">{text.stopped}</p>
        <Button
          type="button"
          className="mt-2.5 h-12 px-4 text-base"
          onClick={() => props.onRetry(purpose)}
        >
          <RotateCw className="size-5" />
          {text.tryAgain}
        </Button>
      </FileRow>
    );
  }
  if (sending && sending.errorCode === null) {
    const percent = Math.round(sending.share * 100);
    return (
      <FileRow label={label} percent={percent}>
        <p className="text-[15px]">
          {text.sending} <span className="figure">{percent}%</span>
        </p>
      </FileRow>
    );
  }
  if (!sending && upload?.status === "PROCESSING") {
    return (
      <FileRow label={label}>
        <p className="text-[15px]">{text.checking}</p>
      </FileRow>
    );
  }
  if (!sending && upload?.status === "READY") {
    return (
      <FileRow
        label={label}
        thumbUrl={upload.thumb_url}
        action={
          <button
            type="button"
            aria-label={`${text.remove}: ${label}`}
            onClick={() => void remove(upload.id)}
            className="flex size-14 shrink-0 items-center justify-center rounded-lg active:bg-secondary"
          >
            <X className="size-6" />
          </button>
        }
      >
        {upload.is_live ? (
          <p className="flex items-center gap-1.5 text-[15px] font-medium text-forest">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-forest text-white">
              <Check className="size-3.5 [stroke-width:2.5]" />
            </span>
            {text.live}
          </p>
        ) : (
          <p className="text-[15px] leading-5 text-muted-foreground">{text.notLive}</p>
        )}
        {problem && <p className="text-[15px] leading-5 text-crimson">{problem}</p>}
      </FileRow>
    );
  }

  const failedWith =
    sending?.errorCode ?? (upload?.status === "FAILED" ? (upload.error_code ?? "FAILED") : null);
  return (
    <Choose
      {...props}
      problem={problem ?? (failedWith && quoteErrorText(failedWith, text))}
      onProblem={setProblem}
    />
  );
}

interface FileRowProps {
  label: string;
  thumbUrl?: string | null;
  percent?: number;
  action?: React.ReactNode;
  children: React.ReactNode;
}

function FileRow({ label, thumbUrl, percent, action, children }: FileRowProps) {
  return (
    <div className="relative flex min-h-[72px] items-center gap-3 overflow-hidden rounded-xl border bg-card p-2">
      {thumbUrl && (
        // Signed and short-lived, so there is nothing for next/image to keep.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={thumbUrl}
          alt=""
          className="size-14 shrink-0 animate-in rounded-lg bg-secondary object-cover duration-300 fade-in-0"
        />
      )}
      <div role="status" className={cn("min-w-0 flex-1 py-1", !thumbUrl && "pl-2")}>
        <p className="text-base font-medium">{label}</p>
        {children}
      </div>
      {action}
      {percent !== undefined && (
        <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 bg-secondary">
          <span
            className="block h-full bg-forest transition-[width] duration-200"
            // Never empty, so that it is clear something has started.
            style={{ width: `${Math.max(8, percent)}%` }}
          />
        </span>
      )}
    </div>
  );
}

interface ChooseProps extends FileSlotProps {
  problem: string | null;
  onProblem: (problem: string | null) => void;
}

function Choose(props: ChooseProps) {
  const { purpose, action, text, language, deviceKey, isNext, problem, onProblem, onFile } = props;
  const gallery = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState<string | null>(null);
  const isClip = purpose === "FAULT_CLIP";
  const Icon = isClip ? Video : CameraIcon;

  async function openCamera() {
    onProblem(null);
    // Old phones, and pages without https, have no camera to offer.
    if (!navigator.mediaDevices || (isClip && !("MediaRecorder" in window))) {
      gallery.current?.click();
      return;
    }
    try {
      const answer = await ai.post("/media/quote-upload/{device_key}/capture-code", {
        path: { device_key: deviceKey },
      });
      setCode(answer.code);
    } catch (error) {
      onProblem(quoteErrorText(errorCodeOf(error), text));
    }
  }

  async function pick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // So that the same file can be chosen again.
    if (!file) return;
    onProblem(null);
    if (isClip) {
      if (!/^video\/(mp4|quicktime|webm)$/.test(file.type)) onProblem(text.badType);
      else if (file.size > MAX_CLIP_BYTES) onProblem(text.tooBig);
      else onFile(purpose, file, null);
      return;
    }
    try {
      onFile(purpose, await shrinkPhoto(file), null);
    } catch {
      onProblem(text.badType);
    }
  }

  return (
    <div className="grid gap-2">
      <input
        ref={gallery}
        type="file"
        accept={isClip ? "video/mp4,video/quicktime,video/webm" : "image/*"}
        onChange={(event) => void pick(event)}
        aria-label={`${action}: ${text.gallery}`}
        className="hidden"
      />
      <div className="flex gap-2.5">
        <Button
          type="button"
          variant={isNext ? "default" : "outline"}
          className="h-14 min-w-0 flex-1 px-3 text-[17px] leading-5 whitespace-normal"
          onClick={() => void openCamera()}
        >
          <Icon className="size-6" />
          {action}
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
      <p role="alert" className="text-base leading-6 font-medium text-crimson empty:hidden">
        {problem}
      </p>
      {code && (
        <Camera
          isClip={isClip}
          code={code}
          text={text}
          language={language}
          onClose={() => setCode(null)}
          onFail={() => {
            setCode(null);
            onProblem(text.noCamera);
          }}
          onUse={(file) => {
            setCode(null);
            onFile(purpose, file, code);
          }}
        />
      )}
    </div>
  );
}
