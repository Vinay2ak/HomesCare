import { cn } from "@/lib/utils";
import type { JobSource, JobStatus } from "@/types/api";

const STATUS: Record<JobStatus, { label: string; tone: string }> = {
  OPEN: { label: "Needs a technician", tone: "bg-muted-foreground" },
  ASSIGNED: { label: "Technician assigned", tone: "bg-foreground" },
  IN_PROGRESS: { label: "Work in progress", tone: "bg-foreground" },
  PROOF_SUBMITTED: { label: "Ready to check", tone: "bg-terracotta" },
  APPROVED: { label: "Approved", tone: "bg-forest" },
  COMPLETED: { label: "Completed", tone: "bg-forest" },
  DISPUTED: { label: "In dispute", tone: "bg-crimson" },
  CANCELLED: { label: "Cancelled", tone: "bg-muted-foreground" },
};

interface JobStatusLabelProps {
  status: JobStatus;
  source: JobSource;
}

export function JobStatusLabel({ status, source }: JobStatusLabelProps) {
  const { tone } = STATUS[status];
  // The homeowner's own technician is never assigned on the platform.
  const label =
    status === "OPEN" && source === "EXTERNAL_LOCAL_WORKER"
      ? "Waiting for photos"
      : STATUS[status].label;
  return (
    <span className="inline-flex items-center gap-1.5 text-foreground">
      <span aria-hidden className={cn("size-1.5 rounded-full", tone)} />
      {label}
    </span>
  );
}
