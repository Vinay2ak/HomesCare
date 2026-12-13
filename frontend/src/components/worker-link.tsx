"use client";

import { Copy, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { copyLink } from "@/lib/share";
import { SITE_URL } from "@/lib/site";
import { useText } from "@/lib/use-language";

interface WorkerLinkProps {
  title: string;
  token: string;
}

/** The technician's private link. Anyone who has it can add proof to this repair. */
export function WorkerLink({ title, token }: WorkerLinkProps) {
  const t = useText();
  const url = `${SITE_URL}/w/${token}`;
  const message = `Hi, for "${title}": please add the before and after photos here when you finish. It takes 30 seconds, no app or login.\nकृपया काम पूरा होने पर पहले और बाद की फ़ोटो यहाँ जोड़ें। 30 सेकंड लगेंगे, कोई ऐप नहीं चाहिए।\n${url}`;
  return (
    <div className="grid gap-4">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        aria-label={t("Open the technician's page", "टेक्नीशियन का पेज खोलें")}
        className="figure block truncate rounded-lg bg-secondary px-3.5 py-3 text-[13px] underline-offset-4 hover:underline"
      >
        {url}
      </a>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <Button asChild size="lg">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(message)}`}
            target="_blank"
            rel="noreferrer"
          >
            <MessageCircle />
            {t("Share on WhatsApp", "WhatsApp पर भेजें")}
          </a>
        </Button>
        <Button
          variant="outline"
          size="lg"
          onClick={() =>
            void copyLink(url, t("Technician's link copied", "टेक्नीशियन का लिंक कॉपी हो गया"))
          }
        >
          <Copy />
          {t("Copy link", "लिंक कॉपी करें")}
        </Button>
      </div>
      <p className="text-sm leading-5 text-muted-foreground">
        {t(
          "Send it only to your technician. It stops working once you approve the repair.",
          "इसे सिर्फ़ अपने टेक्नीशियन को भेजें। मरम्मत मंज़ूर होते ही यह बंद हो जाएगा।",
        )}
      </p>
    </div>
  );
}
