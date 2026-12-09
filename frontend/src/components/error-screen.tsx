import { Brand } from "@/components/brand";

interface ErrorScreenProps {
  title: string;
  children: React.ReactNode;
  action: React.ReactNode;
}

/** A page of its own, for when there is nothing else to show. */
export function ErrorScreen({ title, children, action }: ErrorScreenProps) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-start justify-center px-5">
      <Brand className="mb-8" />
      <h1 className="text-2xl">{title}</h1>
      <p className="mt-2 text-[15px] leading-6 text-muted-foreground">{children}</p>
      <div className="mt-6">{action}</div>
    </main>
  );
}
