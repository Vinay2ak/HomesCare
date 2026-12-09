import { cn } from "@/lib/utils";

/** A house drawn as one line, with an open door. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={cn("size-6", className)}
    >
      <path d="M9.5 20.5H5a1 1 0 0 1-1-1V10.4a1 1 0 0 1 .37-.78l7-5.67a1 1 0 0 1 1.26 0l7 5.67a1 1 0 0 1 .37.78v9.1a1 1 0 0 1-1 1h-4.5v-6h-5" />
    </svg>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <BrandMark />
      <span className="font-heading text-[17px] font-bold tracking-[-0.025em]">HomeCare OS</span>
    </span>
  );
}
