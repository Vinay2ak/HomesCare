import { useQuery } from "@tanstack/react-query";
import { formatPaise } from "@/lib/format";
import { feesQuery, homePlanQuery } from "@/lib/queries";
import { useText } from "@/lib/use-language";

interface FeeNoteProps {
  homeId: string;
  /** Approving is what makes the fee due. */
  isApproving?: boolean;
}

/** Tells the fee before anything starts, and again before the yes that makes it due. */
export function FeeNote({ homeId, isApproving }: FeeNoteProps) {
  const t = useText();
  const fees = useQuery(feesQuery).data;
  const plan = useQuery(homePlanQuery(homeId)).data;
  if (plan && plan.checks_left > 0) {
    return (
      <p className="rounded-lg bg-secondary px-4 py-3 text-sm leading-5">
        {t(
          `Your Parent Home Plan covers this. ${plan.checks_left} of ${plan.checks_total} checks left.`,
          `यह आपके पैरेंट होम प्लान में शामिल है। ${plan.checks_total} में से ${plan.checks_left} चेक बाकी हैं।`,
        )}
      </p>
    );
  }
  if (!fees?.is_open) return null;
  const price = formatPaise(fees.check_paise);
  return (
    <p className="rounded-lg bg-secondary px-4 py-3 text-sm leading-5">
      {isApproving
        ? t(
            `HomeCare's fee of ${price} is due after you approve. You pay it on the next page.`,
            `मंज़ूर करने के बाद HomeCare की ${price} फ़ीस देनी होगी। यह अगले पेज पर देंगे।`,
          )
        : t(
            `A Quote Check costs ${price}, and only if you approve the quote. Otherwise you pay nothing.`,
            `कोटेशन चेक की फ़ीस ${price} है, और तभी जब आप कोटेशन मंज़ूर करें। वरना कुछ नहीं देना है।`,
          )}
    </p>
  );
}
