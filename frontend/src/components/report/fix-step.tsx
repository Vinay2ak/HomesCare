"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, LockKeyhole, Star, UserRound } from "lucide-react";
import { type FormEvent, useRef, useState } from "react";
import { FormError, MoneyField } from "@/components/form";
import { LoadError } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { core, createIdempotencyKey, escrow } from "@/lib/api-client";
import { formatInr, formatInrBand } from "@/lib/format";
import { type IssueSummary, titleFrom } from "@/lib/issue";
import { refreshRepairs, workersQuery } from "@/lib/queries";
import { cn } from "@/lib/utils";
import type { Job, Worker } from "@/types/api";

type Choice = "escrow" | "own";

interface FixStepProps {
  homeId: string;
  issue: IssueSummary;
  onBooked: (job: Job) => void;
  onLinked: (job: Job) => void;
}

export function FixStep({ homeId, issue, onBooked, onLinked }: FixStepProps) {
  const [choice, setChoice] = useState<Choice | null>(null);
  return (
    <div className="grid gap-4">
      <Option
        icon={<LockKeyhole />}
        title="Book with escrow protection"
        text="A verified technician does the work. Your money is held and only paid out when you approve the before and after photos."
        isOpen={choice === "escrow"}
        onOpen={() => setChoice("escrow")}
      >
        <EscrowBooking homeId={homeId} issue={issue} onBooked={onBooked} />
      </Option>
      <Option
        icon={<UserRound />}
        title="Use my own or society technician"
        text="You pay them as usual. They add photos from a link on their phone, and the repair is saved to your Home Passport."
        isOpen={choice === "own"}
        onOpen={() => setChoice("own")}
      >
        <OwnTechnician homeId={homeId} issue={issue} onLinked={onLinked} />
      </Option>
    </div>
  );
}

interface OptionProps {
  icon: React.ReactNode;
  title: string;
  text: string;
  isOpen: boolean;
  onOpen: () => void;
  children: React.ReactNode;
}

function Option({ icon, title, text, isOpen, onOpen, children }: OptionProps) {
  return (
    <section
      className={cn(
        "rounded-2xl border bg-card transition-colors",
        isOpen ? "border-foreground" : "hover:border-foreground/30",
      )}
    >
      <h2 className="font-sans tracking-normal">
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={onOpen}
          className="flex w-full gap-4 rounded-2xl p-5 text-left sm:p-6 [&_svg]:mt-0.5 [&_svg]:size-6 [&_svg]:shrink-0"
        >
          {icon}
          <span>
            <span className="block text-base font-semibold">{title}</span>
            <span className="mt-1 block text-[15px] leading-6 font-normal text-muted-foreground">
              {text}
            </span>
          </span>
        </button>
      </h2>
      {isOpen && <div className="border-t p-5 sm:p-6">{children}</div>}
    </section>
  );
}

const jobBody = (homeId: string, issue: IssueSummary) => ({
  home_id: homeId,
  asset_id: issue.assetId,
  category: issue.category,
  title: titleFrom(issue.description),
  description: issue.description,
  ai_diagnosis_id: issue.diagnosis?.diagnosis_id ?? null,
  estimated_min_inr: issue.diagnosis?.estimated_cost_band_inr.min_inr ?? 0,
  estimated_max_inr: issue.diagnosis?.estimated_cost_band_inr.max_inr ?? 0,
});

/** The middle of the band, to the nearest ₹50 that is still inside it. */
function suggestAmount(issue: IssueSummary): string {
  const band = issue.diagnosis?.estimated_cost_band_inr;
  if (!band || band.max_inr === 0) return "";
  const middle = Math.round((band.min_inr + band.max_inr) / 2 / 50) * 50;
  return String(Math.min(band.max_inr, Math.max(band.min_inr, middle, 1)));
}

interface Booking {
  job: Job | null;
  isAssigned: boolean;
  escrowId: string | null;
  createKey: string;
  fundKey: string;
}

function EscrowBooking({ homeId, issue, onBooked }: Omit<FixStepProps, "onLinked">) {
  const queryClient = useQueryClient();
  // No technician lists "other" as a skill, so show them all.
  const workers = useQuery(workersQuery(issue.category === "OTHER" ? null : issue.category));
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [amount, setAmount] = useState(() => suggestAmount(issue));
  const [problem, setProblem] = useState<string | null>(null);
  // How far an attempt got, so that a retry continues instead of booking or paying twice.
  const booking = useRef<Booking | null>(null);

  const band = issue.diagnosis?.estimated_cost_band_inr;
  const hasBand = band !== undefined && band.max_inr > 0;
  const worker = workers.data?.items.find(({ id }) => id === chosenId) ?? workers.data?.items[0];

  const book = useMutation({
    mutationFn: async ({ workerId, rupees }: { workerId: string; rupees: number }) => {
      const state = (booking.current ??= {
        job: null,
        isAssigned: false,
        escrowId: null,
        createKey: createIdempotencyKey(),
        fundKey: createIdempotencyKey(),
      });
      state.job ??= await core.post("/jobs", {
        body: { ...jobBody(homeId, issue), job_source: "PLATFORM_BOOKED" },
      });
      const job_id = state.job.id;
      if (!state.isAssigned) {
        await core.patch("/jobs/{job_id}/assign", {
          path: { job_id },
          body: { worker_id: workerId },
        });
        state.isAssigned = true;
      }
      state.escrowId ??= (
        await escrow.post("/escrow", {
          body: { job_id, gross_amount_paise: rupees * 100 },
          idempotencyKey: state.createKey,
        })
      ).id;
      await escrow.post("/escrow/{escrow_id}/fund", {
        path: { escrow_id: state.escrowId },
        idempotencyKey: state.fundKey,
      });
      return state.job;
    },
    onSuccess: onBooked,
    onSettled: () => refreshRepairs(queryClient),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!worker || book.isPending) return;
    const rupees = Number(amount);
    const isValid = Number.isInteger(rupees) && rupees >= 1 && rupees <= 10_000_000;
    if (!isValid || (hasBand && (rupees < band.min_inr || rupees > band.max_inr))) {
      setProblem(
        hasBand
          ? `Enter an amount within the fair cost of ${formatInrBand(band.min_inr, band.max_inr)}.`
          : "Enter the amount in whole rupees.",
      );
      return;
    }
    setProblem(null);
    book.mutate({ workerId: worker.id, rupees });
  }

  if (workers.isPending) {
    return (
      <div role="status" className="grid gap-3">
        <span className="sr-only">Loading technicians</span>
        <Skeleton className="h-[72px] rounded-xl" />
        <Skeleton className="h-[72px] rounded-xl" />
      </div>
    );
  }
  if (workers.isError) {
    return <LoadError error={workers.error} onRetry={() => void workers.refetch()} />;
  }
  if (!worker) {
    return (
      <p className="text-[15px] leading-6 text-muted-foreground">
        No verified technician covers this yet. You can still use your own and keep the record.
      </p>
    );
  }

  // Once something is booked, its technician and amount are settled.
  const isStarted = book.isPending || book.isError;
  return (
    <form onSubmit={submit} noValidate className="grid gap-6">
      <fieldset disabled={isStarted} className="min-w-0">
        <legend className="mb-2 text-sm font-medium">Technician</legend>
        <div className="grid gap-2.5">
          {workers.data.items.map((item) => (
            <WorkerOption
              key={item.id}
              worker={item}
              isChosen={item.id === worker.id}
              onChoose={() => setChosenId(item.id)}
            />
          ))}
        </div>
      </fieldset>
      <MoneyField
        label="Amount to hold"
        hint={
          hasBand
            ? `Fair cost is ${formatInrBand(band.min_inr, band.max_inr)}. This is what the technician gets, less fees, when you approve.`
            : "This is what the technician gets, less fees, when you approve."
        }
        disabled={isStarted}
        value={amount}
        onChange={(event) => {
          setProblem(null);
          setAmount(event.target.value.replace(/\D/g, ""));
        }}
      />
      <div className="grid gap-3">
        <p role="alert" className="text-sm text-crimson empty:hidden">
          {problem}
        </p>
        <FormError error={book.error} />
        <Button type="submit" size="lg" aria-disabled={book.isPending}>
          {book.isPending
            ? "Booking…"
            : book.isError
              ? "Try again"
              : `Hold ${amount ? formatInr(Number(amount)) : "payment"} and book`}
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          Payments are simulated for now. No real money moves.
        </p>
      </div>
    </form>
  );
}

interface WorkerOptionProps {
  worker: Worker;
  isChosen: boolean;
  onChoose: () => void;
}

function WorkerOption({ worker, isChosen, onChoose }: WorkerOptionProps) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-center justify-between gap-4 rounded-xl border px-4 py-3.5 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-foreground has-disabled:cursor-default has-disabled:opacity-60",
        isChosen ? "border-foreground bg-secondary/60" : "border-input",
      )}
    >
      <input
        type="radio"
        name="worker"
        checked={isChosen}
        onChange={onChoose}
        className="sr-only"
      />
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-[15px] font-medium">
          <span className="truncate">{worker.full_name ?? "Technician"}</span>
          <BadgeCheck aria-label="Verified" className="size-4 shrink-0 text-forest" />
        </span>
        <span className="mt-0.5 block text-sm text-muted-foreground">
          <span className="figure">{worker.completed_jobs_count}</span>{" "}
          {worker.completed_jobs_count === 1 ? "repair" : "repairs"} on HomeCare
        </span>
      </span>
      {worker.rating_average !== null && (
        <span className="shrink-0 text-right text-sm">
          <span className="flex items-center justify-end gap-1">
            <Star aria-label="Rating" className="size-4" />
            <span className="figure text-[15px]">{worker.rating_average.toFixed(1)}</span>
          </span>
          <span className="text-muted-foreground">{worker.rating_count} ratings</span>
        </span>
      )}
    </label>
  );
}

function OwnTechnician({ homeId, issue, onLinked }: Omit<FixStepProps, "onBooked">) {
  const create = useCreateLocalJob(homeId, onLinked);
  return (
    <div className="grid gap-3">
      <FormError error={create.error} />
      <Button
        size="lg"
        aria-disabled={create.isPending}
        onClick={() => !create.isPending && create.mutate(issue)}
      >
        {create.isPending ? "Creating link…" : "Get a link for my technician"}
      </Button>
    </div>
  );
}

export function useCreateLocalJob(homeId: string, onLinked: (job: Job) => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (issue: IssueSummary) =>
      core.post("/jobs", {
        body: { ...jobBody(homeId, issue), job_source: "EXTERNAL_LOCAL_WORKER" },
      }),
    onSuccess: onLinked,
    onSettled: () => refreshRepairs(queryClient),
  });
}
