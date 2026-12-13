import { useMutation, useQueryClient } from "@tanstack/react-query";
import { core } from "@/lib/api-client";
import type { Payment, PaymentKind } from "@/types/api";

type Fee = { quoteId: string; kind: PaymentKind } | { homeId: string };

/** Opens the payment page for one of HomeCare's fees. A second click gives the same page. */
export function usePay() {
  const queryClient = useQueryClient();
  const pay = useMutation({
    mutationFn: (fee: Fee): Promise<Payment> =>
      "quoteId" in fee
        ? core.post("/quote-checks/{quote_id}/fee", {
            path: { quote_id: fee.quoteId },
            body: { kind: fee.kind },
          })
        : core.post("/homes/{home_id}/plan", { path: { home_id: fee.homeId } }),
    onSuccess: (payment) => {
      // Paid already when an earlier payment had not reached us yet.
      const isDone = payment.status === "PAID";
      window.location.assign(isDone ? `/payments/${payment.id}` : payment.link_url);
    },
    // After an error, too: "already paid" means that the page is out of date.
    onError: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["quotes"] }),
        queryClient.invalidateQueries({ queryKey: ["fees"] }),
      ]),
  });
  // Until the next page opens, the button must not be pressed again.
  return { pay, isBusy: pay.isPending || pay.isSuccess };
}
