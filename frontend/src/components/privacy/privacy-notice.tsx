"use client";

import Link from "next/link";
import { Brand } from "@/components/brand";
import { LanguageToggle } from "@/components/language-toggle";
import { GRIEVANCE_OFFICER } from "@/lib/grievance";
import { NOTICE_VERSION, PRIVACY_TEXT } from "@/lib/privacy-text";
import { formatDate } from "@/lib/format";
import { useBilingualPage, useText } from "@/lib/use-language";

export function PrivacyNotice() {
  const language = useBilingualPage();
  const t = useText();
  const text = PRIVACY_TEXT[language];
  return (
    <div className="mx-auto max-w-[46rem] px-5 pb-20 md:px-8">
      <header className="flex h-20 items-center justify-between gap-4">
        <Link href="/" aria-label="HomeCare OS" className="rounded-md">
          <Brand />
        </Link>
        <LanguageToggle />
      </header>
      <main className="pt-8 md:pt-14">
        <h1 className="text-[40px] leading-[1.1] md:text-[56px]">{text.title}</h1>
        <p className="mt-5 text-lg leading-8 text-muted-foreground md:text-xl">{text.intro}</p>
        <p className="mt-3 text-[15px] text-muted-foreground">
          {t("In force since", "लागू होने की तारीख़")} {formatDate(`${NOTICE_VERSION}T12:00:00Z`)}
        </p>
        {text.sections.map(({ title, points }) => (
          <Section key={title} title={title}>
            <ul className="grid gap-3">
              {points.map((point) => (
                <li key={point} className="text-[17px] leading-7">
                  {point}
                </li>
              ))}
            </ul>
          </Section>
        ))}
        <Section title={text.grievanceTitle} id="complaints">
          <p className="text-[17px] leading-7">{text.grievanceText}</p>
          {GRIEVANCE_OFFICER ? (
            <address className="mt-4 rounded-xl border bg-card p-5 text-[17px] leading-7 not-italic">
              <span className="font-medium">{GRIEVANCE_OFFICER.name}</span>
              <br />
              <a
                className="underline underline-offset-4"
                href={`mailto:${GRIEVANCE_OFFICER.email}`}
              >
                {GRIEVANCE_OFFICER.email}
              </a>
              {GRIEVANCE_OFFICER.phone && (
                <>
                  <br />
                  <a className="figure" href={`tel:${GRIEVANCE_OFFICER.phone}`}>
                    {GRIEVANCE_OFFICER.phone}
                  </a>
                </>
              )}
            </address>
          ) : (
            <p className="mt-4 rounded-xl border border-terracotta/40 bg-terracotta-soft p-5 text-[17px] leading-7">
              {text.noOfficer}
            </p>
          )}
          <p className="mt-6 text-[15px] leading-6 text-muted-foreground">{text.fees}</p>
        </Section>
      </main>
    </div>
  );
}

function Section({
  title,
  id,
  children,
}: {
  title: string;
  id?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      className="mt-10 scroll-mt-6 border-t pt-8 md:grid md:grid-cols-[14rem_1fr] md:gap-10"
    >
      <h2 className="mb-4 text-xl leading-7">{title}</h2>
      <div>{children}</div>
    </section>
  );
}
