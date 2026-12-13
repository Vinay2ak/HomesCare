"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Asked } from "@/components/quote-guest/asked";
import { FileSlot } from "@/components/quote-guest/file-slot";
import { QuoteLines, type Row, toLines } from "@/components/quote-guest/quote-lines";
import { isUpiId, readUpiId, saveUpiId, UpiField } from "@/components/quote-guest/upi-field";
import { Button } from "@/components/ui/button";
import { Step } from "@/components/worker/step";
import { ai, core } from "@/lib/api-client";
import type { Language } from "@/lib/language";
import { acName } from "@/lib/quote-items";
import { quoteLinkQuery, quoteUploadsQuery } from "@/lib/quote-link";
import { errorCodeOf, quoteErrorText, type QuoteText } from "@/lib/quote-text";
import { useQuoteUploads } from "@/lib/use-quote-uploads";
import type { QuoteAppliance, QuoteFilePurpose, QuoteLineInput } from "@/types/api";

// A cheap phone may close the page at any time, so typed items are kept on it.
const draftKey = (token: string) => `homecare.quote-lines.${token}`;

function readRows(token: string): Row[] {
  try {
    return JSON.parse(localStorage.getItem(draftKey(token)) ?? "[]") as Row[];
  } catch {
    return [];
  }
}

function saveRows(token: string, rows: Row[]) {
  try {
    if (rows.length) localStorage.setItem(draftKey(token), JSON.stringify(rows));
    else localStorage.removeItem(draftKey(token));
  } catch {
    // Storage is refused: the items last until the page is closed.
  }
}

interface QuoteFormProps {
  token: string;
  deviceKey: string;
  asset: QuoteAppliance;
  asked: string | null;
  text: QuoteText;
  language: Language;
}

export function QuoteForm(props: QuoteFormProps) {
  const { token, deviceKey, asset, asked, text, language } = props;
  const queryClient = useQueryClient();
  const uploads = useQuery(quoteUploadsQuery(deviceKey));
  const { sending, sendFile, retry } = useQuoteUploads(deviceKey);
  const [rows, setRows] = useState(() => readRows(token));
  const [upiId, setUpiId] = useState(() => readUpiId(token));
  const [problem, setProblem] = useState<string | null>(null);

  function changeRows(next: Row[]) {
    setRows(next);
    setProblem(null);
    saveRows(token, next);
  }

  const send = useMutation({
    mutationFn: (lines: QuoteLineInput[]) =>
      core.post("/quote-upload/{device_key}/send", {
        path: { device_key: deviceKey },
        body: { lines, upi_id: upiId.trim() || null },
      }),
    onSuccess: () => {
      saveRows(token, []);
      saveUpiId(token, "");
      window.scrollTo(0, 0);
    },
    // Also after an error: if only the answer was lost, the quote has arrived.
    onSettled: () => queryClient.invalidateQueries({ queryKey: quoteLinkQuery(token).queryKey }),
  });

  const find = (purpose: QuoteFilePurpose) =>
    uploads.data?.find((upload) => upload.purpose === purpose);
  const isReady = (purpose: QuoteFilePurpose) =>
    !sending[purpose] && find(purpose)?.status === "READY";
  const lines = toLines(rows);
  const hasQuote = isReady("QUOTE_PHOTO") || Boolean(lines?.length);
  const hasGauge = isReady("GAUGE_PHOTO");

  function findProblem(): string | null {
    const active = Object.values(sending).filter((item) => item !== undefined);
    if (lines === null) return text.needLines;
    if (active.some(({ errorCode }) => errorCode !== null)) return text.needRetry;
    if (active.length > 0 || uploads.data?.some(({ status }) => status === "PROCESSING")) {
      return text.needUpload;
    }
    if (!hasQuote) return text.needQuote;
    return upiId.trim() && !isUpiId(upiId) ? text.badUpi : null;
  }

  function submit() {
    if (send.isPending) return;
    const found = findProblem();
    setProblem(found);
    if (!found && lines) send.mutate(lines);
  }

  async function remove(upload_id: string) {
    await ai.delete("/media/quote-upload/{device_key}/files/{upload_id}", {
      path: { device_key: deviceKey, upload_id },
    });
    await queryClient.invalidateQueries({ queryKey: quoteUploadsQuery(deviceKey).queryKey });
  }

  const slot = (purpose: QuoteFilePurpose, action: string, label: string, isNext: boolean) => (
    <FileSlot
      purpose={purpose}
      action={action}
      label={label}
      text={text}
      language={language}
      deviceKey={deviceKey}
      upload={find(purpose)}
      sending={sending[purpose]}
      isNext={isNext}
      onFile={(...file) => {
        setProblem(null);
        sendFile(...file);
      }}
      onRetry={retry}
      onRemove={remove}
    />
  );

  return (
    <>
      <section className="mb-8 rounded-2xl border bg-card p-5">
        <h1 className="text-xl leading-7">{text.title}</h1>
        <p className="mt-1 text-base wrap-anywhere">{acName(asset, language)}</p>
        {asked && <Asked question={asked} text={text} className="mt-4" />}
      </section>
      <ol>
        <Step number={1} title={text.quote} hint={text.quoteHint} isDone={hasQuote} text={text}>
          {slot("QUOTE_PHOTO", text.takeQuote, text.takeQuote, !hasQuote)}
          <QuoteLines rows={rows} onChange={changeRows} text={text} language={language} />
        </Step>
        <Step number={2} title={text.gauge} hint={text.gaugeHint} isDone={hasGauge} text={text}>
          {slot("GAUGE_PHOTO", text.takeGauge, text.takeGauge, hasQuote && !hasGauge)}
        </Step>
        <Step
          number={3}
          title={text.clip}
          hint={text.clipHint}
          isDone={isReady("FAULT_CLIP")}
          text={text}
          isLast
        >
          {slot("FAULT_CLIP", text.takeClip, text.clip, false)}
        </Step>
      </ol>
      <UpiField
        value={upiId}
        text={text}
        onChange={(next) => {
          setUpiId(next);
          setProblem(null);
          saveUpiId(token, next);
        }}
      />
      <div className="mt-6 grid gap-3">
        {hasQuote && !find("GAUGE_PHOTO") && !sending.GAUGE_PHOTO && (
          <p className="rounded-xl border border-terracotta/30 bg-terracotta-soft px-4 py-3 text-base leading-6">
            {text.noGauge}
          </p>
        )}
        <p role="alert" className="text-base font-medium text-crimson empty:hidden">
          {problem ?? (send.error && quoteErrorText(errorCodeOf(send.error), text))}
        </p>
        <Button
          type="button"
          variant={hasQuote ? "forest" : "default"}
          className="h-14 text-[17px]"
          aria-disabled={send.isPending}
          onClick={submit}
        >
          {send.isPending ? `${text.sending}…` : text.send}
        </Button>
      </div>
    </>
  );
}
