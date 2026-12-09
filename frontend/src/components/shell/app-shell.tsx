"use client";

import { motion } from "framer-motion";
import { CircleUserRound, House, type LucideIcon, Wrench } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { Brand } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { restoreSession } from "@/lib/auth";
import { ownsHomes } from "@/lib/roles";
import { cn } from "@/lib/utils";
import { useAuthStore } from "@/stores/auth-store";

interface Tab {
  href: string;
  label: string;
  icon: LucideIcon;
}

const HOME: Tab = { href: "/dashboard", label: "Home", icon: House };
const JOBS: Tab = { href: "/jobs", label: "Repairs", icon: Wrench };
const ACCOUNT: Tab = { href: "/account", label: "Account", icon: CircleUserRound };

const HOMEOWNER_PAGES = /^\/(dashboard|homes|assets)(\/|$)/;

export function AppShell({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  // Technicians and admins have no homes to show.
  const misplaced = user !== null && !ownsHomes(user) && HOMEOWNER_PAGES.test(pathname);

  useEffect(() => {
    if (status === "anonymous") {
      const here = window.location.pathname + window.location.search;
      router.replace(here === HOME.href ? "/login" : `/login?next=${encodeURIComponent(here)}`);
    } else if (misplaced) {
      router.replace(JOBS.href);
    }
  }, [misplaced, router, status]);

  if (status === "unreachable") return <Unreachable />;
  if (!user || misplaced) return <ShellPlaceholder />;

  const tabs = ownsHomes(user) ? [HOME, JOBS, ACCOUNT] : [JOBS, ACCOUNT];
  const isActive = (tab: Tab) =>
    tab === HOME
      ? HOMEOWNER_PAGES.test(pathname)
      : pathname === tab.href || pathname.startsWith(`${tab.href}/`);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-20 border-b bg-background">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-5 md:h-16 md:px-8">
          <Link href={tabs[0].href} aria-label="HomeCare, start page" className="rounded-md">
            <Brand />
          </Link>
          <nav aria-label="Main" className="hidden h-full items-stretch gap-7 md:flex">
            {tabs.map((tab) => (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={isActive(tab) ? "page" : undefined}
                className={cn(
                  "relative flex items-center text-sm font-medium transition-colors",
                  isActive(tab) ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.label}
                {isActive(tab) && (
                  <motion.span
                    layoutId="active-tab"
                    transition={{ type: "spring", stiffness: 600, damping: 45 }}
                    className="absolute inset-x-0 -bottom-px h-0.5 bg-foreground"
                  />
                )}
              </Link>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-5 pt-8 pb-32 md:px-8 md:pt-12 md:pb-20">
        {children}
      </main>

      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-20 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="flex h-16">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = isActive(tab);
            return (
              <Link
                key={tab.href}
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-[color,scale] active:scale-95",
                  active ? "text-foreground" : "text-muted-foreground",
                )}
              >
                <Icon className={cn("size-6", active && "fill-secondary")} />
                {tab.label}
              </Link>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

function ShellPlaceholder() {
  return (
    <div role="status" className="min-h-dvh">
      <span className="sr-only">Loading</span>
      <div className="h-14 border-b md:h-16">
        <div className="mx-auto flex h-full max-w-5xl items-center px-5 md:px-8">
          <Brand />
        </div>
      </div>
    </div>
  );
}

function Unreachable() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-start justify-center px-5">
      <Brand className="mb-8" />
      <h1 className="text-2xl">We can&apos;t reach HomeCare</h1>
      <p className="mt-2 text-[15px] leading-6 text-muted-foreground">
        You are still logged in. Check your connection, then try again.
      </p>
      <Button className="mt-6" onClick={() => void restoreSession()}>
        Try again
      </Button>
    </main>
  );
}
