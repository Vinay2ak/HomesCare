"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Copy, MessageCircle, MessageSquareText } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import { formatStamp } from "@/lib/format";
import { quoteQuery } from "@/lib/queries";
import { acName } from "@/lib/quote-items";
import { copyLink } from "@/lib/share";
import { SITE_URL } from "@/lib/site";
import { useText } from "@/lib/use-language";
import type { QuoteCheckDetail } from "@/types/api";

interface QuoteLinkProps {
  quote: QuoteCheckDetail;
  isExpired: boolean;
}

/** The private link for the technician, or for the parent who is with them. */
export function QuoteLink({ quote, isExpired }: QuoteLinkProps) {
  const t = useText();
  const queryClient = useQueryClient();
  const renew = useMutation({
    mutationFn: () => core.post("/quote-checks/{quote_id}/link", { path: { quote_id: quote.id } }),
    onSuccess: (renewed) => {
      queryClient.setQueryData(quoteQuery(quote.id).queryKey, renewed);
      toast.success(
        t("New link ready. The old one no longer works.", "नया लिंक तैयार है। पुराना अब नहीं चलेगा।"),
      );
    },
  });
  const renewButton = (variant: "default" | "ghost") => (
    <Button
      variant={variant}
      size={variant === "default" ? "lg" : "default"}
      className={variant === "ghost" ? "-ml-4 text-muted-foreground" : "w-full sm:w-auto"}
      aria-disabled={renew.isPending}
      onClick={() => !renew.isPending && renew.mutate()}
    >
      {renew.isPending
        ? t("Making a new link…", "नया लिंक बन रहा है…")
        : t("Make a new link", "नया लिंक बनाएँ")}
    </Button>
  );

  if (isExpired) {
    return (
      <div className="grid gap-4">
        <p className="text-[15px] leading-6">
          {t(
            "This link has ended. Make a new one and send it again. Anything already added stays.",
            "यह लिंक ख़त्म हो गया। नया बनाकर फिर भेजें। जो जुड़ चुका है वह रहेगा।",
          )}
        </p>
        <FormError error={renew.error} />
        <div>{renewButton("default")}</div>
      </div>
    );
  }

  const url = `${SITE_URL}/q/${quote.link_token}`;
  const message = `Please add your quote for the ${acName(quote.asset)} here, with a photo of the pressure gauge. It takes 2 minutes, no app or login.\nकृपया AC का कोटेशन और गेज की फ़ोटो यहाँ भेजें। 2 मिनट लगेंगे, कोई ऐप नहीं चाहिए।\n${url}`;
  const until = formatStamp(quote.link_expires_at);
  return (
    <div className="grid gap-4">
      <p className="figure truncate rounded-lg bg-secondary px-3.5 py-3 text-[13px]">{url}</p>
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
      <div className="grid grid-cols-2 gap-2.5">
        <Button asChild variant="outline" size="lg">
          <a href={`sms:?&body=${encodeURIComponent(message)}`}>
            <MessageSquareText />
            SMS
          </a>
        </Button>
        <Button
          variant="outline"
          size="lg"
          onClick={() => void copyLink(url, t("Link copied", "लिंक कॉपी हो गया"))}
        >
          <Copy />
          {t("Copy link", "लिंक कॉपी करें")}
        </Button>
      </div>
      <p className="text-sm leading-5 text-muted-foreground">
        {t(
          `Send it to the technician, or to your parent. It works on the first phone that opens it, until ${until.day}, ${until.time}.`,
          `इसे टेक्नीशियन को या अपने माता-पिता को भेजें। जिस फ़ोन पर पहले खुलेगा उसी पर चलेगा, ${until.day}, ${until.time} तक।`,
        )}
      </p>
      <FormError error={renew.error} />
      <div>{renewButton("ghost")}</div>
    </div>
  );
}
