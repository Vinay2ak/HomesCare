import type { Text } from "@/lib/language";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import type { JobSource, JobStatus } from "@/types/api";

const STATUS: Record<JobStatus, { label: Text; tone: string }> = {
  OPEN: { label: { en: "Needs a technician", hi: "टेक्नीशियन चाहिए" }, tone: "bg-muted-foreground" },
  ASSIGNED: { label: { en: "Technician assigned", hi: "टेक्नीशियन तय है" }, tone: "bg-foreground" },
  IN_PROGRESS: { label: { en: "Work in progress", hi: "काम चल रहा है" }, tone: "bg-foreground" },
  PROOF_SUBMITTED: { label: { en: "Ready to check", hi: "जाँच के लिए तैयार" }, tone: "bg-terracotta" },
  APPROVED: { label: { en: "Approved", hi: "मंज़ूर" }, tone: "bg-forest" },
  COMPLETED: { label: { en: "Completed", hi: "पूरी हुई" }, tone: "bg-forest" },
  DISPUTED: { label: { en: "In dispute", hi: "विवाद में" }, tone: "bg-crimson" },
  CANCELLED: { label: { en: "Cancelled", hi: "रद्द" }, tone: "bg-muted-foreground" },
};

interface JobStatusLabelProps {
  status: JobStatus;
  source: JobSource;
}

export function JobStatusLabel({ status, source }: JobStatusLabelProps) {
  const t = useText();
  const { tone } = STATUS[status];
  // The homeowner's own technician is never assigned on the platform.
  const label =
    status === "OPEN" && source === "EXTERNAL_LOCAL_WORKER"
      ? t("Waiting for photos", "फ़ोटो का इंतज़ार")
      : t(STATUS[status].label);
  return (
    <span className="inline-flex items-center gap-1.5 text-foreground">
      <span aria-hidden className={cn("size-1.5 rounded-full", tone)} />
      {label}
    </span>
  );
}
