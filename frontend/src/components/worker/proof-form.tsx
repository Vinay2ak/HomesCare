"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, ScanText } from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { PhotoSlot } from "@/components/worker/photo-slot";
import { ai, core } from "@/lib/api-client";
import { toE164 } from "@/lib/phone";
import { readDraft, saveDraft } from "@/lib/proof-draft";
import { workerCardQuery } from "@/lib/queries";
import { uploadWorkerPhoto } from "@/lib/upload";
import { usePhotoUploads } from "@/lib/use-photo-uploads";
import { cn } from "@/lib/utils";
import { type WorkerText, workerError } from "@/lib/worker-text";
import type { WorkerJobCard, WorkerUploadPurpose } from "@/types/api";

const isAmount = (value: number) => value >= 1 && value <= 10_000_000;

interface ProofFormProps {
  token: string;
  job: WorkerJobCard;
  text: WorkerText;
}

export function ProofForm({ token, job, text }: ProofFormProps) {
  const queryClient = useQueryClient();
  const [draft] = useState(() => readDraft(token));
  const send =
    (purpose: WorkerUploadPurpose) => (file: File, onProgress: (share: number) => void) =>
      uploadWorkerPhoto(token, file, purpose, onProgress);
  const before = usePhotoUploads(send("BEFORE_PROOF"), 5, draft.before);
  const after = usePhotoUploads(send("AFTER_PROOF"), 5, draft.after);
  const parts = usePhotoUploads(send("PART_PROOF"), 5, draft.parts);
  const bill = usePhotoUploads(send("INVOICE"), 1, draft.bill);
  const [amount, setAmount] = useState(draft.amount);
  const [name, setName] = useState(draft.name);
  const [phone, setPhone] = useState(draft.phone);
  const [hasTried, setHasTried] = useState(false);
  const isExternal = job.job_source === "EXTERNAL_LOCAL_WORKER";
  const billKey = bill.keys[0];

  useEffect(() => {
    saveDraft(token, {
      before: before.keys,
      after: after.keys,
      parts: parts.keys,
      bill: bill.keys,
      amount,
      name,
      phone,
    });
  });

  const readBill = useMutation({
    mutationFn: (object_key: string) =>
      ai.post("/ai/worker-link/{worker_magic_token}/extract-invoice", {
        path: { worker_magic_token: token },
        body: { object_key },
      }),
    onSuccess: ({ total_inr }) => {
      if (total_inr !== null && isAmount(total_inr)) setAmount(String(total_inr));
    },
  });
  const wasRead = readBill.data && isAmount(readBill.data.total_inr ?? 0);

  const submit = useMutation({
    mutationFn: () =>
      core.post("/worker-link/{worker_magic_token}/submit-proof", {
        path: { worker_magic_token: token },
        body: {
          before_photo_keys: before.keys,
          after_photo_keys: after.keys,
          part_photo_keys: parts.keys,
          invoice_photo_key: billKey ?? null,
          final_amount_inr: Number(amount),
          external_worker_name: isExternal ? name.trim() : null,
          external_worker_phone: isExternal ? toE164("+91", phone) : null,
        },
      }),
    // Also after an error: if only the answer was lost, the proof has arrived.
    onSettled: () => queryClient.invalidateQueries({ queryKey: workerCardQuery(token).queryKey }),
  });

  function findProblem(): string | null {
    const all = [before, after, parts, bill];
    if (before.photos.length === 0) return text.needBefore;
    if (after.photos.length === 0) return text.needAfter;
    if (all.some(({ hasFailed }) => hasFailed)) return text.needRetry;
    if (all.some(({ isUploading }) => isUploading)) return text.needUpload;
    if (!isAmount(Number(amount))) return text.needAmount;
    if (isExternal && !name.trim()) return text.needName;
    if (isExternal && !toE164("+91", phone)) return text.needPhone;
    return null;
  }
  const problem = findProblem();

  function finish(event: FormEvent) {
    event.preventDefault();
    if (submit.isPending) return;
    setHasTried(true);
    if (!problem) submit.mutate();
  }

  const hasBefore = before.keys.length > 0;
  const hasAfter = after.keys.length > 0;
  return (
    <form onSubmit={finish} noValidate>
      <ol>
        <Step
          number={1}
          title={text.stepBefore}
          hint={text.stepBeforeHint}
          isDone={hasBefore}
          text={text}
        >
          <PhotoSlot
            text={text}
            action={text.takeBefore}
            label={text.before}
            uploads={before}
            isNext={before.photos.length === 0}
          />
        </Step>
        <Step
          number={2}
          title={text.stepAfter}
          hint={text.stepAfterHint}
          isDone={hasAfter}
          text={text}
        >
          <PhotoSlot
            text={text}
            action={text.takePart}
            label={text.part}
            uploads={parts}
            optional
          />
          <PhotoSlot
            text={text}
            action={text.takeAfter}
            label={text.after}
            uploads={after}
            isNext={before.photos.length > 0 && after.photos.length === 0}
          />
          <PhotoSlot text={text} action={text.takeBill} label={text.bill} uploads={bill} optional />
          {billKey && (
            <Button
              type="button"
              variant="secondary"
              className="h-14 text-[17px]"
              aria-disabled={readBill.isPending}
              onClick={() => !readBill.isPending && readBill.mutate(billKey)}
            >
              <ScanText className="size-6" />
              {readBill.isPending ? text.readingBill : text.readBill}
            </Button>
          )}
        </Step>
        <Step
          number={3}
          title={text.stepBill}
          hint={text.stepBillHint}
          isDone={isAmount(Number(amount))}
          text={text}
          isLast
        >
          <div>
            <label htmlFor="amount" className="mb-1.5 block text-base font-medium">
              {text.amount}
            </label>
            <div className="relative">
              <span
                aria-hidden
                className="figure pointer-events-none absolute inset-y-0 left-4 flex items-center text-[32px]"
              >
                ₹
              </span>
              <input
                id="amount"
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                maxLength={8}
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value.replace(/\D/g, ""));
                  readBill.reset();
                }}
                aria-describedby="bill-note"
                className={cn(field, "figure h-[72px] pl-13 text-[32px] font-medium")}
              />
            </div>
            <p id="bill-note" role="status" className="mt-2 text-[15px] leading-5 empty:hidden">
              {readBill.isError || (readBill.data && !wasRead)
                ? text.billUnreadable
                : readBill.data &&
                  (readBill.data.model_used === "mock" ? text.billSample : text.billRead)}
            </p>
          </div>
          {isExternal && (
            <>
              <Field id="name" label={text.name}>
                <input
                  id="name"
                  autoComplete="name"
                  maxLength={120}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  className={cn(field, "h-14 text-lg")}
                />
              </Field>
              <Field id="phone" label={text.phone}>
                <input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  className={cn(field, "figure h-14 text-lg")}
                />
              </Field>
            </>
          )}
          <p role="alert" className="text-base font-medium text-crimson empty:hidden">
            {(hasTried && problem) || (submit.error && workerError(submit.error, text))}
          </p>
          <Button
            type="submit"
            variant={problem && !submit.isPending ? "default" : "forest"}
            className="h-14 text-[17px]"
            aria-disabled={submit.isPending}
          >
            {submit.isPending ? text.submitting : text.submit}
          </Button>
        </Step>
      </ol>
    </form>
  );
}

const field =
  "w-full min-w-0 rounded-xl border border-foreground bg-card px-4 outline-none focus:ring-2 focus:ring-foreground";

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-base font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}

interface StepProps {
  number: number;
  title: string;
  hint: string;
  isDone: boolean;
  isLast?: boolean;
  text: WorkerText;
  children: React.ReactNode;
}

function Step({ number, title, hint, isDone, isLast, text, children }: StepProps) {
  return (
    <li className={cn("relative pl-12", !isLast && "pb-9")}>
      {!isLast && (
        <span
          aria-hidden
          className={cn(
            "absolute top-11 bottom-2 left-[17.5px] w-px",
            isDone ? "bg-forest" : "bg-input",
          )}
        />
      )}
      <span
        className={cn(
          "absolute top-0 left-0 flex size-9 items-center justify-center rounded-full border text-lg font-semibold transition-colors duration-200",
          isDone ? "border-forest bg-forest text-white" : "border-foreground bg-card",
        )}
      >
        {isDone ? (
          <Check aria-label={text.done} className="size-5 [stroke-width:2.5]" />
        ) : (
          <span className="figure">{number}</span>
        )}
      </span>
      <h2 className="pt-1 text-xl leading-7">{title}</h2>
      <p className="mt-0.5 text-base">{hint}</p>
      <div className="mt-4 grid gap-3">{children}</div>
    </li>
  );
}
