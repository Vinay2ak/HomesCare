"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api-client";
import { useText } from "@/lib/use-language";

export function PageHeading({ title }: { title: string }) {
  return <h1 className="mb-6 text-[28px] leading-9 md:mb-8 md:text-[32px]">{title}</h1>;
}

export function ListSkeleton({ rows }: { rows: number }) {
  const t = useText();
  return (
    <div role="status" className="grid gap-4">
      <span className="sr-only">{t("Loading", "लोड हो रहा है")}</span>
      {Array.from({ length: rows }, (_, row) => (
        <Skeleton key={row} className="h-20 rounded-xl" />
      ))}
    </div>
  );
}

interface EmptyStateProps {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}

export function EmptyState({ title, children, action }: EmptyStateProps) {
  return (
    <div className="rounded-xl border bg-card px-5 py-10 md:px-8">
      <h2 className="text-lg">{title}</h2>
      <p className="mt-1.5 max-w-md text-[15px] leading-6 text-muted-foreground">{children}</p>
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function NotFound({ title, children }: { title: string; children: React.ReactNode }) {
  const t = useText();
  return (
    <EmptyState
      title={title}
      action={
        <Button asChild variant="outline">
          <Link href="/dashboard">{t("Go to your dashboard", "अपने घर के पेज पर जाएँ")}</Link>
        </Button>
      }
    >
      {children}
    </EmptyState>
  );
}

export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="-mt-2 mb-5 -ml-1 inline-flex items-center gap-1.5 rounded-md p-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft className="size-4" />
      {children}
    </Link>
  );
}

export function LoadError({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const t = useText();
  return (
    <div role="alert" className="rounded-xl border bg-card px-5 py-6 md:px-6">
      <p className="text-[15px]">{errorMessage(error)}</p>
      <Button variant="outline" className="mt-4" onClick={onRetry}>
        {t("Try again", "फिर कोशिश करें")}
      </Button>
    </div>
  );
}
