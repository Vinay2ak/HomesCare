import { ArrowLeft } from "lucide-react";

export function StepHeading({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-8">
      <h1 className="text-[40px] leading-[1.1] sm:text-[clamp(3rem,8vh,4rem)]">{title}</h1>
      <p className="mt-6 border-t pt-6 text-lg leading-7 text-muted-foreground">{children}</p>
    </div>
  );
}

export function FieldError({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-2.5 text-sm text-crimson empty:hidden">
      {children}
    </p>
  );
}

export function BackButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mt-1 mb-5 -ml-1 inline-flex items-center gap-1.5 rounded-md p-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft className="size-4" />
      {children}
    </button>
  );
}
