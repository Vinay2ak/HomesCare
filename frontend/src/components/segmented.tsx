import { cn } from "@/lib/utils";

interface SegmentedProps<T> {
  /** What is chosen here, for screen readers. */
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

/** Switches between a few views of one page. */
export function Segmented<T extends string | boolean>(props: SegmentedProps<T>) {
  const { label, options, value, onChange } = props;
  return (
    <div
      role="group"
      aria-label={label}
      className="mb-6 flex w-fit max-w-full gap-1 rounded-xl border bg-secondary p-1"
    >
      {options.map((option) => (
        <button
          key={option.label}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={cn(
            "h-9 min-w-24 rounded-lg border px-3 text-sm font-medium whitespace-nowrap transition-colors",
            option.value === value
              ? "bg-card"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
