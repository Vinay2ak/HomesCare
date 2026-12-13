"use client";

import { useQuery } from "@tanstack/react-query";
import { Check, CirclePlay, ImageOff } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { Modal } from "@/components/modal";
import { LoadError } from "@/components/page";
import { VerdictLabel } from "@/components/quotes/quote-row";
import { Skeleton } from "@/components/ui/skeleton";
import { formatPaise } from "@/lib/format";
import type { Text } from "@/lib/language";
import { quoteFilesQuery } from "@/lib/queries";
import { lineName } from "@/lib/quote-items";
import { reviewerText } from "@/lib/reviewer-hindi";
import { useLanguage, useText } from "@/lib/use-language";
import { totalOf } from "@/lib/verdicts";
import type { QuoteCheckDetail, QuoteFile, QuoteFilePurpose } from "@/types/api";

export const FILE_KINDS: { purpose: QuoteFilePurpose; title: Text; missing: Text }[] = [
  {
    purpose: "QUOTE_PHOTO",
    title: { en: "Written quote", hi: "लिखा हुआ कोटेशन" },
    missing: { en: "No photo. The items were typed in.", hi: "फ़ोटो नहीं है। चीज़ें टाइप की गईं।" },
  },
  {
    purpose: "GAUGE_PHOTO",
    title: { en: "Pressure gauge", hi: "प्रेशर गेज" },
    missing: {
      en: "Not added. Ask for a photo of the gauge before paying for gas.",
      hi: "नहीं जोड़ी गई। गैस के पैसे देने से पहले गेज की फ़ोटो माँगें।",
    },
  },
  {
    purpose: "FAULT_CLIP",
    title: { en: "Video of the fault", hi: "ख़राबी का वीडियो" },
    missing: {
      en: "Not added. Ask to see the fault if the repair is costly.",
      hi: "नहीं जोड़ा गया। मरम्मत महँगी हो तो ख़राबी दिखाने को कहें।",
    },
  },
];

export function QuoteLinesCard({ lines }: { lines: QuoteCheckDetail["lines"] }) {
  const t = useText();
  const [language] = useLanguage();
  return (
    <section className="rounded-2xl border bg-card">
      <h2 className="px-5 pt-5 text-lg sm:px-6 sm:pt-6">
        {t("What it charges for", "किस चीज़ के पैसे माँगे")}
      </h2>
      {lines.length === 0 ? (
        <p className="px-5 pt-2 pb-5 text-[15px] leading-6 text-muted-foreground sm:px-6 sm:pb-6">
          {t(
            "No items were typed. The prices are in the photo of the quote.",
            "चीज़ें टाइप नहीं की गईं। कीमतें कोटेशन की फ़ोटो में हैं।",
          )}
        </p>
      ) : (
        <dl className="mt-3 divide-y">
          {lines.map((line) => (
            <div
              key={line.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-4 px-5 py-3.5 text-[15px] sm:px-6"
            >
              <dt className="wrap-anywhere">
                {lineName(line, language)}
                {line.added_by_reviewer && (
                  <span className="block text-sm text-muted-foreground">
                    {t("Read from the photo", "फ़ोटो से पढ़ा गया")}
                  </span>
                )}
              </dt>
              <dd className="figure">{formatPaise(line.amount_paise)}</dd>
              {line.verdict && (
                <dd className="col-span-2 mt-1.5 text-sm leading-5">
                  <VerdictLabel verdict={line.verdict} />
                  {line.fair_min_paise !== null && line.fair_max_paise !== null && (
                    <span className="ml-2">
                      {t("Fair range", "सही दायरा")}{" "}
                      <span className="figure whitespace-nowrap">
                        {formatPaise(line.fair_min_paise)}–{formatPaise(line.fair_max_paise)}
                      </span>
                    </span>
                  )}
                  {line.reason && (
                    <span className="mt-1 block wrap-anywhere text-muted-foreground">
                      {reviewerText(line.reason, language)}
                    </span>
                  )}
                </dd>
              )}
            </div>
          ))}
          <div className="flex items-baseline justify-between gap-4 px-5 py-4 font-medium sm:px-6">
            <dt>{t("Total asked", "कुल माँगा")}</dt>
            <dd className="figure text-xl">{formatPaise(totalOf(lines))}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

/** The photos and the clip, each with whether it was taken on the spot. */
export function QuoteFiles({ quote }: { quote: QuoteCheckDetail }) {
  const t = useText();
  const urls = useQuery(
    quoteFilesQuery(
      quote.id,
      quote.files.map(({ id }) => id),
    ),
  );
  const [openId, setOpenId] = useState<string | null>(null);
  const open = quote.files.find(({ id }) => id === openId);
  const openKind = FILE_KINDS.find(({ purpose }) => purpose === open?.purpose);
  const openUrl = openId ? urls.data?.get(openId)?.url : undefined;

  if (urls.isError && !urls.data) {
    return <LoadError error={urls.error} onRetry={() => void urls.refetch()} />;
  }
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-6">
      <h2 className="text-lg">{t("Photos and video", "फ़ोटो और वीडियो")}</h2>
      <ul className="mt-4 grid gap-5 sm:grid-cols-3 sm:gap-4">
        {FILE_KINDS.map(({ purpose, title, missing }) => {
          const file = quote.files.find((item) => item.purpose === purpose);
          return (
            <li key={purpose} className="flex min-w-0 gap-4 sm:block">
              {file ? (
                <FileButton
                  file={file}
                  title={t(title)}
                  thumbUrl={urls.data?.get(file.id)?.thumb_url}
                  onOpen={() => {
                    // Signed addresses last 5 minutes; a page may stay open for longer.
                    if (urls.isStale) void urls.refetch();
                    setOpenId(file.id);
                  }}
                />
              ) : (
                <span className="flex aspect-square w-28 shrink-0 items-center justify-center rounded-lg border border-dashed border-input text-muted-foreground sm:w-full">
                  <ImageOff className="size-6" />
                </span>
              )}
              <div className="min-w-0 sm:mt-2.5">
                <h3 className="font-sans text-[15px] font-medium tracking-normal">{t(title)}</h3>
                {file ? (
                  <FileSource file={file} />
                ) : (
                  <p className="mt-0.5 text-sm leading-5 text-muted-foreground">{t(missing)}</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <Modal
        open={open !== undefined}
        onOpenChange={(isOpen) => !isOpen && setOpenId(null)}
        title={openKind ? t(openKind.title) : ""}
        description={
          open?.capture_code
            ? t(
                `Taken live while code ${open.capture_code} was on the technician's screen.`,
                `उसी समय ली गई, जब टेक्नीशियन की स्क्रीन पर कोड ${open.capture_code} था।`,
              )
            : t(
                "Chosen from a gallery, so it may be from another day or another AC.",
                "गैलरी से चुनी गई, इसलिए किसी और दिन या किसी और AC की हो सकती है।",
              )
        }
      >
        {!openUrl ? (
          <Skeleton className="aspect-[4/3] rounded-lg" />
        ) : open?.purpose === "FAULT_CLIP" ? (
          <video src={openUrl} controls autoPlay playsInline className="w-full rounded-lg" />
        ) : (
          // Signed and short-lived, so there is nothing for next/image to keep.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={openUrl} alt="" className="w-full rounded-lg" />
        )}
      </Modal>
    </section>
  );
}

interface FileButtonProps {
  file: QuoteFile;
  title: string;
  thumbUrl: string | undefined;
  onOpen: () => void;
}

function FileButton({ file, title, thumbUrl, onOpen }: FileButtonProps) {
  const t = useText();
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${t("Open", "खोलें")}: ${title}`}
      className="group relative block aspect-square w-28 shrink-0 overflow-hidden rounded-lg border bg-secondary sm:w-full"
    >
      {thumbUrl && (
        <Image
          src={thumbUrl}
          alt=""
          fill
          unoptimized
          className="object-cover transition-[scale] duration-300 group-hover:scale-[1.03]"
        />
      )}
      {file.purpose === "FAULT_CLIP" && (
        <span className="absolute inset-0 m-auto flex size-12 items-center justify-center rounded-full bg-foreground text-background">
          <CirclePlay className="size-6" />
        </span>
      )}
    </button>
  );
}

export function FileSource({ file }: { file: QuoteFile }) {
  const t = useText();
  if (!file.is_live) {
    return (
      <p className="mt-0.5 text-sm text-terracotta">
        {t("From the gallery, not live", "गैलरी से, उसी समय की नहीं")}
      </p>
    );
  }
  return (
    <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-forest">
      <Check className="size-4 [stroke-width:2.5]" />
      {t("Taken live", "उसी समय ली गई")}
      <span className="figure text-muted-foreground">{file.capture_code}</span>
    </p>
  );
}
