"use client";

import { motion } from "framer-motion";
import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { toJpeg } from "@/lib/quote-photo";
import type { QuoteText } from "@/lib/quote-text";
import { cn } from "@/lib/utils";

const CLIP_SECONDS = 20;
/** The length of the ring around the shutter, which empties while recording. */
const RING = 2 * Math.PI * 37;

interface CameraProps {
  isClip: boolean;
  /** Shown during the capture. The server made it just now, so an old picture cannot have it. */
  code: string;
  text: QuoteText;
  language: string;
  onUse: (file: Blob) => void;
  onClose: () => void;
  onFail: () => void;
}

async function openStream(isClip: boolean): Promise<MediaStream> {
  const video = { facingMode: { ideal: "environment" }, width: { ideal: isClip ? 1280 : 1920 } };
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio: isClip });
  } catch (error) {
    // Without a microphone, a silent clip is still useful.
    if (isClip) return navigator.mediaDevices.getUserMedia({ video });
    throw error;
  }
}

export function Camera({ isClip, code, text, language, onUse, onClose, onFail }: CameraProps) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const [isReady, setIsReady] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [taken, setTaken] = useState<{ file: Blob; url: string } | null>(null);

  const failed = useRef(onFail);
  useEffect(() => {
    failed.current = onFail;
  });

  useEffect(() => {
    let isClosed = false;
    // Also turns the phone's camera light off.
    const stop = () => stream.current?.getTracks().forEach((track) => track.stop());
    openStream(isClip).then(
      (opened) => {
        stream.current = opened;
        if (isClosed) stop();
        else if (video.current) video.current.srcObject = opened;
      },
      () => {
        if (!isClosed) failed.current();
      },
    );
    return () => {
      isClosed = true;
      stop();
    };
  }, [isClip]);

  useEffect(
    () => () => {
      if (taken) URL.revokeObjectURL(taken.url);
    },
    [taken],
  );

  const show = (file: Blob) => setTaken({ file, url: URL.createObjectURL(file) });

  function record() {
    if (!stream.current) return;
    const mimeType = ["video/mp4", "video/webm"].find((type) =>
      MediaRecorder.isTypeSupported(type),
    );
    const pieces: Blob[] = [];
    const tape = new MediaRecorder(stream.current, { mimeType, videoBitsPerSecond: 1_500_000 });
    const timer = setTimeout(() => tape.stop(), CLIP_SECONDS * 1000);
    tape.ondataavailable = ({ data }) => pieces.push(data);
    tape.onstop = () => {
      clearTimeout(timer);
      setIsRecording(false);
      show(new Blob(pieces, { type: tape.mimeType }));
    };
    tape.start();
    recorder.current = tape;
    setIsRecording(true);
  }

  function press() {
    const view = video.current;
    if (!view) return;
    if (isRecording) recorder.current?.stop();
    else if (isClip) record();
    else toJpeg(view, view.videoWidth, view.videoHeight, code).then(show, onFail);
  }

  const preview = "absolute inset-0 size-full object-contain";
  return (
    <Dialog.Root open onOpenChange={(isOpen) => !isOpen && onClose()}>
      <Dialog.Portal>
        <Dialog.Content
          lang={language}
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex animate-in flex-col bg-foreground text-background outline-none fade-in-0"
        >
          <div className="flex h-[72px] shrink-0 items-center justify-between gap-4 px-5">
            <Dialog.Title className="sr-only">{isClip ? text.takeClip : text.shutter}</Dialog.Title>
            <p className="flex items-baseline gap-2 text-base">
              {!taken && (
                <>
                  {text.code}
                  <strong className="figure text-[28px] leading-none font-medium">{code}</strong>
                </>
              )}
            </p>
            <Dialog.Close
              aria-label={text.close}
              className="-mr-2 flex size-14 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-background active:bg-background/10"
            >
              <X className="size-7" />
            </Dialog.Close>
          </div>
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <video
              ref={video}
              autoPlay
              muted
              playsInline
              onLoadedData={() => setIsReady(true)}
              className={cn(preview, taken && "invisible")}
            />
            {taken && isClip && <video src={taken.url} controls playsInline className={preview} />}
            {taken && !isClip && (
              <>
                {/* A local preview, which next/image cannot optimise. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={taken.url} alt="" className={preview} />
                <motion.span
                  aria-hidden
                  initial={{ opacity: 0.9 }}
                  animate={{ opacity: 0 }}
                  transition={{ duration: 0.35, ease: "easeOut" }}
                  className="pointer-events-none absolute inset-0 bg-white"
                />
              </>
            )}
          </div>
          <div className="flex min-h-36 shrink-0 items-center justify-center gap-3 px-5 pb-[env(safe-area-inset-bottom)]">
            {taken ? (
              <>
                <Button
                  variant="ghost"
                  className="h-14 flex-1 border-background/60 text-[17px] hover:bg-background/10 hover:text-background"
                  onClick={() => setTaken(null)}
                >
                  {text.retake}
                </Button>
                <Button
                  variant="outline"
                  className="h-14 flex-1 text-[17px] text-foreground"
                  onClick={() => onUse(taken.file)}
                >
                  {text.useThis}
                </Button>
              </>
            ) : (
              <button
                type="button"
                onClick={press}
                disabled={!isReady}
                aria-label={isRecording ? text.stop : isClip ? text.record : text.shutter}
                className="relative grid size-20 place-items-center rounded-full transition-transform outline-none focus-visible:ring-4 focus-visible:ring-background/50 active:scale-95 disabled:opacity-40"
              >
                <svg
                  viewBox="0 0 80 80"
                  aria-hidden
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="4"
                  className="absolute inset-0 size-full -rotate-90"
                >
                  <circle cx="40" cy="40" r="37" opacity={isRecording ? 0.3 : 1} />
                  {isRecording && (
                    <motion.circle
                      cx="40"
                      cy="40"
                      r="37"
                      strokeDasharray={RING}
                      initial={{ strokeDashoffset: 0 }}
                      animate={{ strokeDashoffset: RING }}
                      transition={{ duration: CLIP_SECONDS, ease: "linear" }}
                    />
                  )}
                </svg>
                <span
                  className={cn(
                    "transition-all duration-200",
                    isRecording ? "size-7 rounded-md" : "size-15 rounded-full",
                    isClip ? "bg-crimson" : "bg-background",
                  )}
                />
              </button>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
