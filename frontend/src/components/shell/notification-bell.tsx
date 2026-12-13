"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Modal } from "@/components/modal";
import { ListSkeleton, LoadError } from "@/components/page";
import { ai } from "@/lib/api-client";
import { formatDate, formatStamp } from "@/lib/format";
import { notificationsQuery } from "@/lib/queries";
import { type Translate, useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import { VERDICTS } from "@/lib/verdicts";
import type { Notification, Verdict } from "@/types/api";

interface MessageText {
  title: string;
  text?: string;
  href?: string;
}

/** The backend stores a template's name and its values; the words for the app are here. */
function describe({ template_name, payload_json }: Notification, t: Translate): MessageText | null {
  const value = payload_json as Record<string, string | undefined>;
  const verdict = VERDICTS[value.verdict as Verdict];
  const until = value.expires_on ? formatDate(value.expires_on) : "";
  switch (template_name) {
    case "quote_verdict":
      return {
        title: `${verdict ? t(verdict.label) : t("Verdict ready", "नतीजा तैयार")}: ${value.appliance}`,
        text: t("The verdict on your quote is ready.", "आपके कोटेशन का नतीजा तैयार है।"),
        href: `/quotes/${value.quote_id}`,
      };
    case "quote_waiting":
      return {
        title: `New quote: ${value.appliance}`,
        text: "It is waiting for a reviewer.",
        href: `/reviews/${value.quote_id}`,
      };
    case "warranty_certificate":
      return {
        title: t(`Under warranty: ${value.job_title}`, `वारंटी में: ${value.job_title}`),
        text: t(
          `Certificate ${value.certificate_code}, until ${until}.`,
          `सर्टिफ़िकेट ${value.certificate_code}, ${until} तक।`,
        ),
      };
    case "warranty_expiring":
      return {
        title: t(`Warranty ends soon: ${value.job_title}`, `वारंटी जल्द ख़त्म: ${value.job_title}`),
        text: t(`It lasts until ${until}.`, `यह ${until} तक है।`),
      };
    case "worker_proof_link":
      return {
        title: t(`New job: ${value.job_title}`, `नया काम: ${value.job_title}`),
        text: t("The payment is held. You can start.", "पैसा सुरक्षित रखा है। आप काम शुरू कर सकते हैं।"),
      };
    case "worker_payout_receipt":
      return {
        title: t(`${value.amount} paid to you`, `आपको ${value.amount} मिले`),
        text: value.job_title,
      };
    default:
      return null;
  }
}

export function NotificationBell() {
  const t = useText();
  const queryClient = useQueryClient();
  const [isOpen, setIsOpen] = useState(false);
  const messages = useQuery(notificationsQuery);
  const unread = messages.data?.unread ?? 0;
  const markRead = useMutation({
    mutationFn: () => ai.post("/notifications/read"),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationsQuery.queryKey }),
  });

  function change(open: boolean) {
    setIsOpen(open);
    // On closing, so that the new ones stay marked while they are being read.
    if (!open && unread > 0) markRead.mutate();
  }

  return (
    <>
      <button
        type="button"
        aria-label={
          unread ? t(`Messages, ${unread} new`, `मैसेज, ${unread} नए`) : t("Messages", "मैसेज")
        }
        onClick={() => change(true)}
        className="relative -mr-2 flex size-11 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:text-foreground"
      >
        <Bell className="size-[22px]" />
        {unread > 0 && (
          <span
            aria-hidden
            className="figure absolute top-1.5 right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-crimson px-1 text-[11px] font-medium text-white"
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>
      <Modal open={isOpen} onOpenChange={change} title={t("Messages", "मैसेज")}>
        {messages.isPending ? (
          <ListSkeleton rows={3} />
        ) : messages.isError ? (
          <LoadError error={messages.error} onRetry={() => void messages.refetch()} />
        ) : messages.data.items.length === 0 ? (
          <p className="text-[15px] leading-6 text-muted-foreground">
            {t(
              "Nothing yet. We write to you here when a verdict is ready or a warranty is about to end.",
              "अभी कुछ नहीं। नतीजा तैयार होने पर या वारंटी ख़त्म होने से पहले हम यहाँ लिखेंगे।",
            )}
          </p>
        ) : (
          <ul className="-mx-3">
            {messages.data.items.map((message) => (
              <Message key={message.id} message={message} onOpen={() => change(false)} />
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}

function Message({ message, onOpen }: { message: Notification; onOpen: () => void }) {
  const t = useText();
  const content = describe(message, t);
  if (!content) return null;
  const stamp = formatStamp(message.created_at);
  const isNew = message.read_at === null;
  const body = (
    <>
      <span
        aria-hidden
        className={cn("mt-2 size-2 shrink-0 rounded-full", isNew && "bg-crimson")}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] leading-6 font-medium wrap-anywhere">
          {content.title}
          {isNew && <span className="sr-only"> ({t("new", "नया")})</span>}
        </span>
        <span className="block text-sm leading-5 text-muted-foreground">{content.text}</span>
      </span>
      <time
        dateTime={message.created_at}
        className="figure shrink-0 text-right text-xs leading-6 text-muted-foreground"
      >
        {stamp.day}, {stamp.time}
      </time>
    </>
  );
  const style = "flex items-start gap-3 rounded-lg px-3 py-3";
  return (
    <li>
      {content.href ? (
        <Link
          href={content.href}
          onClick={onOpen}
          className={cn(style, "transition-colors hover:bg-secondary/60")}
        >
          {body}
        </Link>
      ) : (
        <div className={style}>{body}</div>
      )}
    </li>
  );
}
