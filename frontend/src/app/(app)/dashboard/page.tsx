"use client";

import { useQueries, useQuery } from "@tanstack/react-query";
import { Camera, ChevronDown, ChevronRight, ClipboardPen, Plus, Share2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { HealthRing } from "@/components/health-ring";
import { AddHome } from "@/components/homes/add-home";
import { LoadError } from "@/components/page";
import { QuoteCard } from "@/components/quotes/quote-card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatInr, formatPaise } from "@/lib/format";
import { homesQuery, homeSummaryQuery, jobEscrowQuery, jobsByStatusQuery } from "@/lib/queries";
import { sharePassport } from "@/lib/share";
import { useLanguage, useText } from "@/lib/use-language";
import { useAuthStore } from "@/stores/auth-store";
import { useHomeStore } from "@/stores/home-store";
import type { Home } from "@/types/api";

export default function DashboardPage() {
  const t = useText();
  const firstName = useAuthStore((state) => state.user?.full_name?.split(" ")[0]);
  const { selectedId, select } = useHomeStore();
  const [adding, setAdding] = useState(false);
  const homes = useQuery(homesQuery);
  const home = homes.data?.find(({ id }) => id === selectedId) ?? homes.data?.[0];

  return (
    <>
      <header className="mb-8 flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[15px] text-muted-foreground">
            {firstName ? t(`Hello, ${firstName}`, `नमस्ते, ${firstName}`) : t("Hello", "नमस्ते")}
          </p>
          {homes.isPending ? (
            <Skeleton className="mt-1.5 h-9 w-56" />
          ) : (
            <HomeSwitcher homes={homes.data ?? []} current={home} onSelect={select} />
          )}
        </div>
        {home && (
          <Button variant="ghost" className="-mr-2 px-2" onClick={() => setAdding(true)}>
            <Plus />
            {t("Add", "जोड़ें")}{" "}
            <span className="-ml-0.5 max-sm:sr-only">{t("a home", "नया घर")}</span>
          </Button>
        )}
      </header>

      {homes.isPending ? (
        <StatsSkeleton />
      ) : homes.isError ? (
        <LoadError error={homes.error} onRetry={() => void homes.refetch()} />
      ) : home ? (
        <>
          <AttentionStrip />
          <QuoteCard home={home} />
          <HomeStats key={home.id} home={home} />
          <QuickActions home={home} />
        </>
      ) : (
        <FirstHome onAdd={() => setAdding(true)} />
      )}
      <AddHome open={adding} onOpenChange={setAdding} onAdded={(added) => select(added.id)} />
    </>
  );
}

interface HomeSwitcherProps {
  homes: Home[];
  current: Home | undefined;
  onSelect: (id: string) => void;
}

function HomeSwitcher({ homes, current, onSelect }: HomeSwitcherProps) {
  const t = useText();
  const heading = "text-[28px] leading-9 md:text-[32px] md:leading-10";
  if (homes.length < 2) {
    return (
      <h1 className={`${heading} wrap-anywhere`}>{current?.nickname ?? t("Welcome", "स्वागत है")}</h1>
    );
  }
  return (
    <div className="relative -mx-2 rounded-lg px-2 transition-colors focus-within:ring-2 focus-within:ring-foreground hover:bg-secondary">
      <h1 className={`${heading} flex items-center gap-2`}>
        <span className="truncate">{current?.nickname}</span>
        <ChevronDown aria-hidden className="size-6 shrink-0 text-muted-foreground" />
      </h1>
      <select
        aria-label={t("Switch home", "घर बदलें")}
        value={current?.id}
        onChange={(event) => onSelect(event.target.value)}
        className="absolute inset-0 size-full cursor-pointer appearance-none text-base opacity-0"
      >
        {homes.map((home) => (
          <option key={home.id} value={home.id}>
            {home.nickname}, {home.city}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Repairs in every home, because each one holds someone's money. */
function AttentionStrip() {
  const t = useText();
  const jobs = useQuery(jobsByStatusQuery("PROOF_SUBMITTED")).data?.items ?? [];
  const escrows = useQueries({
    queries: jobs
      .filter((job) => job.job_source === "PLATFORM_BOOKED")
      .map((job) => jobEscrowQuery(job.id)),
  });
  if (jobs.length === 0) return null;

  const held = escrows
    .map(({ data }) => data?.escrow)
    .filter((escrow) => escrow?.status === "FUNDED" || escrow?.status === "PROOF_LOCKED")
    .reduce((sum, escrow) => sum + (escrow?.gross_amount_paise ?? 0), 0);
  return (
    <section
      aria-label={t("Needs your attention", "आपको देखना है")}
      className="mb-6 flex flex-col gap-4 rounded-xl border border-terracotta/30 bg-terracotta-soft p-5 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="text-[15px] leading-6 font-medium">
        {t(
          `${jobs.length === 1 ? "1 repair" : `${jobs.length} repairs`} waiting for your before/after approval`,
          `${jobs.length} मरम्मत की पहले/बाद की फ़ोटो आपकी मंज़ूरी के इंतज़ार में`,
        )}
        {held > 0 && (
          <span className="block font-normal text-terracotta">
            <span className="figure">{formatPaise(held)}</span> {t("in escrow", "सुरक्षित रखे हैं")}
          </span>
        )}
      </p>
      <Button asChild className="shrink-0">
        <Link href={jobs.length === 1 ? `/jobs/${jobs[0].id}` : "/jobs"}>
          {t("Inspect & Approve", "देखें और मंज़ूर करें")}
        </Link>
      </Button>
    </section>
  );
}

const statCard = "flex min-h-36 flex-col justify-between rounded-xl border bg-card p-5";
const statGrid = "grid grid-cols-2 gap-4 lg:grid-cols-4";

function HomeStats({ home }: { home: Home }) {
  const t = useText();
  const [language] = useLanguage();
  const summary = useQuery(homeSummaryQuery(home.id));
  if (summary.isPending) return <StatsSkeleton />;
  if (summary.isError) {
    return <LoadError error={summary.error} onRetry={() => void summary.refetch()} />;
  }
  const { active_warranty_count, home_health_score, total_spend_inr, verified_repair_count } =
    summary.data;
  return (
    <section aria-label={t("Home health", "घर की सेहत")}>
      <div className={statGrid}>
        <div className={`${statCard} items-start gap-3`}>
          <HealthRing score={home_health_score} language={language} />
          <p className="text-sm text-muted-foreground">
            {t("Home Health Score", "घर की सेहत का स्कोर")}
          </p>
        </div>
        <Stat
          label={t("Protected warranties", "चालू वारंटी")}
          value={String(active_warranty_count)}
        />
        <Stat
          label={t("Verified repairs", "सबूत वाली मरम्मत")}
          value={String(verified_repair_count)}
        />
        <Stat label={t("Total logged spend", "कुल दर्ज ख़र्च")} value={formatInr(total_spend_inr)} />
      </div>
      <Link
        href={`/homes/${home.id}`}
        className="mt-4 flex items-center justify-between gap-4 rounded-xl border bg-card px-5 py-4 transition-colors hover:border-foreground/30"
      >
        <span>
          <span className="block text-[15px] font-medium">
            {t("Open Home Passport", "होम पासपोर्ट खोलें")}
          </span>
          <span className="mt-0.5 block text-sm text-muted-foreground">
            {t(
              "Rooms, appliances, service timeline and warranties",
              "कमरे, उपकरण, सर्विस का इतिहास और वारंटी",
            )}
          </span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
      </Link>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={statCard}>
      {/* Long amounts must fit half a phone's width. */}
      <p
        className={`figure leading-none font-medium ${value.length > 7 ? "text-[22px] sm:text-[28px]" : "text-[32px]"}`}
      >
        {value}
      </p>
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

function StatsSkeleton() {
  const t = useText();
  return (
    <div role="status" className={statGrid}>
      <span className="sr-only">{t("Loading", "लोड हो रहा है")}</span>
      {[0, 1, 2, 3].map((card) => (
        <Skeleton key={card} className="h-36 rounded-xl" />
      ))}
    </div>
  );
}

function QuickActions({ home }: { home: Home }) {
  const t = useText();
  return (
    <section className="mt-10">
      <h2 className="text-lg">{t("Quick actions", "जल्दी करें")}</h2>
      <div className="mt-3.5 grid gap-4 md:grid-cols-3">
        <Action
          icon={<Camera />}
          title={t("Report an Issue", "ख़राबी बताएँ")}
          note={t("AI check from a photo", "फ़ोटो से AI जाँच")}
          href={`/homes/${home.id}/report`}
        />
        <Action
          icon={<ClipboardPen />}
          title={t("Log Local Technician Job", "अपने टेक्नीशियन का काम दर्ज करें")}
          note={t("Keep the record of your own repair", "अपनी करवाई मरम्मत का रिकॉर्ड रखें")}
          href={`/homes/${home.id}/report?log=local`}
        />
        <Action
          icon={<Share2 />}
          title={t("Share Home Passport", "होम पासपोर्ट शेयर करें")}
          note={t("Copy a link without your address", "बिना पते वाला लिंक कॉपी करें")}
          onClick={() => void sharePassport(home.public_passport_slug)}
        />
      </div>
    </section>
  );
}

interface ActionProps {
  icon: React.ReactNode;
  title: string;
  note: string;
  href?: string;
  onClick?: () => void;
}

function Action({ icon, title, note, href, onClick }: ActionProps) {
  const className =
    "flex items-start gap-3.5 rounded-xl border bg-card p-5 text-left transition-[border-color,scale] hover:border-foreground/30 active:scale-[0.99] [&_svg]:mt-0.5 [&_svg]:size-5 [&_svg]:shrink-0";
  const content = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium">{title}</span>
        <span className="mt-0.5 block text-sm text-muted-foreground">{note}</span>
      </span>
    </>
  );
  return href ? (
    <Link href={href} className={className}>
      {content}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={className}>
      {content}
    </button>
  );
}

function FirstHome({ onAdd }: { onAdd: () => void }) {
  const t = useText();
  const steps = [
    [
      t("Add your home", "अपना घर जोड़ें"),
      t("A name and an address. It takes a minute.", "एक नाम और पता। एक मिनट लगेगा।"),
    ],
    [
      t("Add one appliance", "एक उपकरण जोड़ें"),
      t(
        "Photograph its sticker and the details fill themselves in.",
        "उसके स्टिकर की फ़ोटो लें, जानकारी अपने आप भर जाएगी।",
      ),
    ],
    [
      t("Let the record build itself", "रिकॉर्ड ख़ुद बनता जाएगा"),
      t(
        "Every repair adds its price, photos and warranty.",
        "हर मरम्मत अपनी कीमत, फ़ोटो और वारंटी जोड़ती है।",
      ),
    ],
  ];
  return (
    <section className="rounded-2xl border bg-card p-6 md:p-10">
      <h2 className="max-w-md text-2xl leading-8 text-balance">
        {t("Start your home's permanent record", "अपने घर का पक्का रिकॉर्ड शुरू करें")}
      </h2>
      <ol className="mt-8 grid gap-6 md:grid-cols-3 md:gap-8">
        {steps.map(([title, text], index) => (
          <li key={title} className="border-t pt-4">
            <span className="figure text-[13px] text-muted-foreground">0{index + 1}</span>
            <p className="mt-2 text-[15px] font-medium">{title}</p>
            <p className="mt-1 text-sm leading-5 text-muted-foreground">{text}</p>
          </li>
        ))}
      </ol>
      <Button size="lg" className="mt-9 w-full sm:w-auto" onClick={onAdd}>
        {t("Add your home", "अपना घर जोड़ें")}
      </Button>
    </section>
  );
}
