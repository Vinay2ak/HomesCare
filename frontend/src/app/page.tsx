import { House, KeyRound, type LucideIcon, Plane } from "lucide-react";
import Link from "next/link";
import { Brand } from "@/components/brand";
import { HowItWorks } from "@/components/landing/how-it-works";
import { PassportPreview } from "@/components/landing/passport-preview";
import { Reveal } from "@/components/landing/reveal";
import { Button } from "@/components/ui/button";

const LINKS = [
  { href: "#how-it-works", label: "How it Works" },
  { href: "#home-passport", label: "Home Passport" },
  { href: "#who-its-for", label: "For NRIs & Landlords" },
];

const AUDIENCES: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Plane,
    title: "NRI & Remote Owners",
    text: "See what was broken, what was fixed and what it cost, from any time zone. The technician is paid only after you approve the photos.",
  },
  {
    icon: KeyRound,
    title: "Landlord–Tenant Handovers",
    text: "Hand over the flat with its record. Both sides start from the same facts about every appliance, so deposits are easier to settle.",
  },
  {
    icon: House,
    title: "Everyday Homeowners",
    text: "Know a fair price before the technician arrives, and find the warranty when the same thing breaks again.",
  },
];

export default function LandingPage() {
  return (
    <>
      {/* Without JavaScript nothing would fade in. */}
      <noscript>
        <style>{"[data-reveal]{opacity:1!important;transform:none!important}"}</style>
      </noscript>

      <header className="sticky top-0 z-20 border-b bg-background">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-5 md:px-8">
          <Link href="/" aria-label="HomeCare OS" className="rounded-md">
            <Brand />
          </Link>
          <nav aria-label="Main" className="hidden gap-8 md:flex">
            <SectionLinks />
          </nav>
          <OpenHome />
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-x-16 gap-y-14 px-5 pt-14 pb-20 md:px-8 md:pt-20 lg:grid-cols-[1.15fr_1fr] lg:pb-28 xl:gap-x-24">
          <Reveal>
            <h1 className="text-[40px] leading-[1.06] font-bold text-balance sm:text-[54px] lg:text-[60px]">
              Every home deserves a permanent health record.
            </h1>
            <p className="mt-6 max-w-[34rem] text-[17px] leading-7 text-muted-foreground sm:text-lg sm:leading-8">
              HomeCare OS is a neutral repair ledger: it checks the price before you agree, holds
              your payment until there is photo proof, and keeps a 60-day warranty on the work.
            </p>
            <OpenHome className="mt-9 h-12 px-7 text-[15px]" />
          </Reveal>
          <Reveal delay={0.12}>
            <PassportPreview />
          </Reveal>
        </section>

        <HowItWorks />

        <section id="who-its-for" className="scroll-mt-16 border-t">
          <div className="mx-auto max-w-6xl px-5 py-20 md:px-8 md:py-28">
            <Reveal>
              <h2 className="text-[30px] leading-[1.15] md:text-[40px]">
                Built for real Indian homes
              </h2>
            </Reveal>
            <ul className="mt-12 grid gap-4 md:grid-cols-3 md:gap-5">
              {AUDIENCES.map(({ icon: Icon, title, text }, index) => (
                <li key={title}>
                  <Reveal
                    delay={index * 0.06}
                    className="h-full rounded-xl border bg-card p-6 lg:p-7"
                  >
                    <Icon className="size-6" />
                    <h3 className="mt-6 text-lg">{title}</h3>
                    <p className="mt-2 text-[15px] leading-6 text-muted-foreground">{text}</p>
                  </Reveal>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col gap-8 px-5 py-10 md:flex-row md:items-center md:justify-between md:px-8">
          <Brand />
          <nav aria-label="Footer" className="flex flex-col gap-4 sm:flex-row sm:gap-8">
            <SectionLinks />
            <Link
              href="/privacy"
              className="rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            >
              Privacy and complaints
            </Link>
          </nav>
        </div>
      </footer>
    </>
  );
}

function SectionLinks() {
  return LINKS.map(({ href, label }) => (
    <a
      key={href}
      href={href}
      className="rounded-md text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
    >
      {label}
    </a>
  ));
}

/** Always leads to the sign-in page, which offers to continue when there is a session. */
function OpenHome({ className }: { className?: string }) {
  return (
    <Button asChild className={`rounded-full ${className ?? ""}`}>
      <Link href="/login">Open Your Home</Link>
    </Button>
  );
}
