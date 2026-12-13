"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "framer-motion";
import Link from "next/link";
import { toast } from "sonner";
import { VerdictLabel } from "@/components/quotes/quote-row";
import { Button } from "@/components/ui/button";
import { core, errorMessage } from "@/lib/api-client";
import { formatDate, formatPaise } from "@/lib/format";
import { acName, QUOTE_ITEMS } from "@/lib/quote-items";
import { cn } from "@/lib/utils";
import type { PricePoint } from "@/types/api";

export function PriceRow({ price }: { price: PricePoint }) {
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: (status: "IN_USE" | "LEFT_OUT") =>
      core.patch("/price-book/prices/{price_id}", {
        path: { price_id: price.id },
        body: { status },
      }),
    onError: (error) => toast.error(errorMessage(error)),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["prices"] }),
  });
  const isLeftOut = price.status === "LEFT_OUT";
  const paid = price.final_amount_paise ?? price.quoted_amount_paise;
  const name = QUOTE_ITEMS.en[price.item];
  const hasAc = price.brand || price.tonnage || price.ac_type;
  const button = (status: "IN_USE" | "LEFT_OUT", label: string) => (
    <Button
      variant="outline"
      aria-label={`${label}: ${name}, ${formatPaise(paid)}`}
      aria-disabled={change.isPending}
      onClick={() => !change.isPending && change.mutate(status)}
    >
      {label}
    </Button>
  );

  return (
    <motion.li
      layout="position"
      exit={{ opacity: 0, x: 16 }}
      transition={{ duration: 0.16, ease: "easeOut" }}
      className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4 md:px-6"
    >
      <div className={cn("min-w-0 flex-1 basis-64", isLeftOut && "text-muted-foreground")}>
        <h2 className="flex flex-wrap items-baseline gap-x-3 font-sans text-[15px] font-medium tracking-normal">
          {name}
          <span className={cn("figure text-base", isLeftOut && "line-through")}>
            {formatPaise(paid)}
          </span>
        </h2>
        <p className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-sm text-muted-foreground">
          {price.final_amount_paise !== null && (
            <span>
              Asked <span className="figure">{formatPaise(price.quoted_amount_paise)}</span>
            </span>
          )}
          <span className="wrap-anywhere">
            {[price.area, price.city].filter(Boolean).join(", ")}
          </span>
          <span>{formatDate(price.quoted_on)}</span>
          {hasAc && (
            <span className="wrap-anywhere">{acName({ ...price, model_number: null })}</span>
          )}
          {price.verdict && <VerdictLabel verdict={price.verdict} />}
          {price.quote_check_id ? (
            <Link
              href={`/reviews/${price.quote_check_id}`}
              className="underline underline-offset-4 hover:text-foreground"
            >
              See the quote
            </Link>
          ) : (
            <span>{price.source === "SEED" ? "From a file" : "Typed in"}</span>
          )}
          {isLeftOut && <span className="text-foreground">Left out</span>}
        </p>
      </div>
      <div className="flex gap-2">
        {price.status !== "IN_USE" &&
          button("IN_USE", price.status === "WAITING" ? "Use" : "Use again")}
        {!isLeftOut && button("LEFT_OUT", "Leave out")}
      </div>
    </motion.li>
  );
}
