"use client";

import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { toast } from "sonner";
import { HomePlans } from "@/components/fees/home-plans";
import { LanguageToggle } from "@/components/language-toggle";
import { PageHeading } from "@/components/page";
import { PrivacySettings } from "@/components/privacy/privacy-settings";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api-client";
import { logOut } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import type { Text } from "@/lib/language";
import { formatPhone } from "@/lib/phone";
import { ownsHomes, reviewsQuotes } from "@/lib/roles";
import { useText } from "@/lib/use-language";
import { useAuthStore } from "@/stores/auth-store";
import type { User } from "@/types/api";

const ROLE_NAMES: Record<User["role"], Text> = {
  homeowner: { en: "Homeowner", hi: "घर के मालिक" },
  tenant: { en: "Tenant", hi: "किराएदार" },
  technician: { en: "Technician", hi: "टेक्नीशियन" },
  reviewer: { en: "Price reviewer", hi: "जाँचकर्ता" },
  admin: { en: "HomeCare support", hi: "HomeCare सपोर्ट" },
};

export default function AccountPage() {
  const t = useText();
  const user = useAuthStore((state) => state.user);
  const leave = useMutation({
    mutationFn: logOut,
    onError: (error) => toast.error(errorMessage(error)),
  });
  if (!user) return null; // For the moment between logging out and leaving the page.

  return (
    <>
      <PageHeading title={t("Account", "खाता")} />
      <dl className="max-w-xl divide-y rounded-xl border bg-card">
        {user.full_name && <Row label={t("Name", "नाम")}>{user.full_name}</Row>}
        <Row label={t("Mobile number", "मोबाइल नंबर")}>
          <span className="figure">{formatPhone(user.phone)}</span>
        </Row>
        <Row label={t("Account type", "खाते का प्रकार")}>{t(ROLE_NAMES[user.role])}</Row>
        <Row label={t("Joined", "कब से")}>{formatDate(user.created_at)}</Row>
        {!reviewsQuotes(user) && (
          <div className="flex items-center justify-between gap-6 px-5 py-3 text-[15px]">
            <dt className="text-muted-foreground">{t("Language", "भाषा")}</dt>
            <dd>
              <LanguageToggle small />
            </dd>
          </div>
        )}
      </dl>
      {ownsHomes(user) && <HomePlans />}
      <PrivacySettings user={user} />
      <div className="mt-8 flex max-w-xl flex-wrap items-center justify-between gap-4">
        <Button variant="outline" disabled={leave.isPending} onClick={() => leave.mutate()}>
          {leave.isPending ? t("Logging out", "लॉग आउट हो रहा है") : t("Log out", "लॉग आउट")}
        </Button>
        <Link
          href="/privacy"
          className="rounded-md py-1 text-[15px] font-medium underline underline-offset-4"
        >
          {t("Privacy notice and complaints", "प्राइवेसी नोटिस और शिकायत")}
        </Link>
      </div>
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-6 px-5 py-4 text-[15px]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right">{children}</dd>
    </div>
  );
}
