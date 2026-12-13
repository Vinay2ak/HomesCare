"use client";

import { useQuery } from "@tanstack/react-query";
import { Share2 } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Tabs } from "radix-ui";
import { HealthRing } from "@/components/health-ring";
import { RoomsTab } from "@/components/homes/rooms-tab";
import { TimelineTab } from "@/components/homes/timeline-tab";
import { WarrantiesTab } from "@/components/homes/warranties-tab";
import { BackLink, ListSkeleton, LoadError, NotFound } from "@/components/page";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { isMissing } from "@/lib/api-client";
import { homeQuery } from "@/lib/queries";
import { sharePassport } from "@/lib/share";
import { useLanguage, useText } from "@/lib/use-language";
import type { HomeDetail } from "@/types/api";

const TABS = [
  { value: "rooms", label: { en: "Rooms & Assets", hi: "कमरे और उपकरण" } },
  { value: "timeline", label: { en: "Service Timeline", hi: "सर्विस का इतिहास" } },
  { value: "warranties", label: { en: "Warranties", hi: "वारंटी" } },
];

export default function HomePassportPage() {
  const t = useText();
  const { id } = useParams<{ id: string }>();
  const search = useSearchParams();
  const home = useQuery(homeQuery(id));
  const requested = search.get("tab");
  const tab = TABS.some(({ value }) => value === requested) ? requested! : TABS[0].value;

  if (isMissing(home.error)) {
    return (
      <NotFound title={t("We can't find this home", "यह घर नहीं मिला")}>
        {t(
          "It may belong to another account, or the link may be incomplete.",
          "हो सकता है यह किसी और खाते का हो, या लिंक अधूरा हो।",
        )}
      </NotFound>
    );
  }

  return (
    <>
      <BackLink href="/dashboard">{t("Dashboard", "घर का पेज")}</BackLink>
      {home.isPending ? (
        <HeaderSkeleton />
      ) : home.isError ? (
        <LoadError error={home.error} onRetry={() => void home.refetch()} />
      ) : (
        <>
          <HomeHeader home={home.data} />
          <Tabs.Root
            value={tab}
            // In the address, so that links, reloads and the back button keep the tab.
            onValueChange={(value) => window.history.replaceState(null, "", `?tab=${value}`)}
          >
            <Tabs.List
              aria-label={t("Home passport", "होम पासपोर्ट")}
              className="-mx-5 mb-8 flex gap-6 overflow-x-auto border-b px-5 [scrollbar-width:none] md:mx-0 md:gap-8 md:px-0"
            >
              {TABS.map(({ value, label }) => (
                <Tabs.Trigger
                  key={value}
                  value={value}
                  className="-mb-px shrink-0 border-b-2 border-transparent py-3 text-[15px] font-medium text-muted-foreground transition-colors hover:text-foreground outline-none focus-visible:rounded-t-md focus-visible:bg-secondary focus-visible:text-foreground data-[state=active]:border-foreground data-[state=active]:text-foreground"
                >
                  {t(label)}
                </Tabs.Trigger>
              ))}
            </Tabs.List>
            <Tabs.Content value="rooms" className="outline-none">
              <RoomsTab home={home.data} highlightedId={search.get("asset")} />
            </Tabs.Content>
            <Tabs.Content value="timeline" className="outline-none">
              <TimelineTab homeId={id} />
            </Tabs.Content>
            <Tabs.Content value="warranties" className="outline-none">
              <WarrantiesTab homeId={id} />
            </Tabs.Content>
          </Tabs.Root>
        </>
      )}
    </>
  );
}

function HomeHeader({ home }: { home: HomeDetail }) {
  const t = useText();
  const [language] = useLanguage();
  return (
    <header className="mb-6 flex items-center justify-between gap-5 md:mb-8">
      <div className="min-w-0">
        <h1 className="text-[28px] leading-9 wrap-anywhere md:text-[32px] md:leading-10">
          {home.nickname}
        </h1>
        <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
          {[home.flat_number, home.society_name, home.address_line, home.city]
            .filter(Boolean)
            .join(", ")}
        </p>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <Button asChild>
            <Link href={`/homes/${home.id}/report`}>{t("Report an issue", "ख़राबी बताएँ")}</Link>
          </Button>
          <Button variant="outline" onClick={() => void sharePassport(home.public_passport_slug)}>
            <Share2 />
            {t("Share passport", "पासपोर्ट शेयर करें")}
          </Button>
        </div>
      </div>
      <HealthRing score={home.home_health_score} language={language} />
    </header>
  );
}

function HeaderSkeleton() {
  return (
    <>
      <Skeleton className="h-10 w-64 max-w-full" />
      <Skeleton className="mt-3 mb-12 h-5 w-80 max-w-full" />
      <ListSkeleton rows={3} />
    </>
  );
}
