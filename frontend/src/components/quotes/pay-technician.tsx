import { Copy, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPaise } from "@/lib/format";
import { copyLink } from "@/lib/share";
import { useText } from "@/lib/use-language";
import { totalOf } from "@/lib/verdicts";
import type { QuoteCheckDetail } from "@/types/api";

/** The family pays the technician themselves. Nothing of it passes through HomeCare. */
export function PayTechnician({ quote }: { quote: QuoteCheckDetail }) {
  const t = useText();
  const total = totalOf(quote.lines);
  const upiId = quote.technician_upi_id;
  return (
    <section aria-labelledby="technician" className="rounded-2xl border bg-card p-5 sm:p-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="technician" className="text-lg">
          {t("For the technician", "टेक्नीशियन के लिए")}
        </h2>
        <p className="figure text-xl font-medium">{formatPaise(total)}</p>
      </div>
      <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
        {t(
          "Pay them directly, once the work is done. They get all of it at once, and HomeCare never holds this money.",
          "काम पूरा होने पर सीधे उन्हें दें। पूरी रकम तुरंत उन्हें मिलती है, और HomeCare यह पैसा कभी नहीं रखता।",
        )}
      </p>
      {upiId ? (
        <>
          <div className="mt-4 rounded-xl bg-secondary px-4 py-3.5">
            <p className="text-sm text-muted-foreground">
              {t("Their UPI ID, as added with the quote", "उनकी UPI ID, जो कोटेशन के साथ आई")}
            </p>
            <p className="figure mt-0.5 text-[17px] leading-6 font-medium wrap-anywhere">{upiId}</p>
          </div>
          <div className="mt-4 flex flex-wrap gap-2.5">
            <Button
              variant="outline"
              onClick={() => void copyLink(upiId, t("UPI ID copied", "UPI ID कॉपी हो गई"))}
            >
              <Copy />
              {t("Copy the UPI ID", "UPI ID कॉपी करें")}
            </Button>
            {/* A computer has no UPI app to open. */}
            <Button asChild variant="outline" className="hidden pointer-coarse:inline-flex">
              <a href={upiLink(upiId, total)}>
                <Smartphone />
                {t("Open a UPI app", "UPI ऐप खोलें")}
              </a>
            </Button>
          </div>
          <p className="mt-4 text-sm leading-5 text-muted-foreground">
            {t(
              "Before you pay, check that your UPI app shows the technician's name.",
              "पैसे देने से पहले देखें कि UPI ऐप में टेक्नीशियन का ही नाम दिख रहा है।",
            )}
          </p>
        </>
      ) : (
        <p className="mt-4 rounded-xl bg-secondary px-4 py-3.5 text-[15px] leading-6">
          {t(
            "No UPI ID came with the quote. Ask the technician for it, and check the name your UPI app shows before you pay.",
            "कोटेशन के साथ UPI ID नहीं आई। टेक्नीशियन से माँगें, और पैसे देने से पहले UPI ऐप में नाम देखें।",
          )}
        </p>
      )}
    </section>
  );
}

const upiLink = (upiId: string, paise: number) =>
  `upi://pay?pa=${encodeURIComponent(upiId)}&am=${(paise / 100).toFixed(2)}&cu=INR&tn=${encodeURIComponent("AC repair")}`;
