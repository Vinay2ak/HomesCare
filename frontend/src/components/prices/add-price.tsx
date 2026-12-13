"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { FormError, MoneyField, SelectField, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import { todayInIndia } from "@/lib/format";
import { PRICED_ITEMS } from "@/lib/price-file";
import { QUOTE_ITEMS } from "@/lib/quote-items";
import type { QuoteItem } from "@/types/api";

const SIZES = ["0.8", "1", "1.5", "2", "2.5", "3"];
const EMPTY = { item: "", asked: "", paid: "", city: "", area: "", date: "", brand: "", size: "" };

/** One price from a bill or a written quote. */
export function AddPrice({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const add = useMutation({
    mutationFn: () =>
      core.post("/price-book/prices", {
        body: {
          item: form.item as QuoteItem,
          quoted_amount_paise: Number(form.asked) * 100,
          final_amount_paise: form.paid ? Number(form.paid) * 100 : null,
          city: form.city,
          area: form.area.trim() || null,
          quoted_on: form.date,
          brand: form.brand.trim() || null,
          tonnage: form.size ? Number(form.size) : null,
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["prices"] });
      toast.success("Price added");
      onDone();
    },
  });
  const isBusy = add.isPending || add.isSuccess;

  const field = (name: keyof typeof EMPTY) => ({
    value: form[name],
    onChange: (event: { target: { value: string } }) =>
      setForm({ ...form, [name]: event.target.value }),
  });
  const rupees = (name: "asked" | "paid") => ({
    maxLength: 6,
    value: form[name],
    onChange: (event: { target: { value: string } }) =>
      setForm({ ...form, [name]: event.target.value.replace(/\D/g, "").replace(/^0+/, "") }),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!isBusy) add.mutate();
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <SelectField label="Item" {...field("item")}>
        <option value="" disabled>
          Choose
        </option>
        {PRICED_ITEMS.map((item) => (
          <option key={item} value={item}>
            {QUOTE_ITEMS.en[item]}
          </option>
        ))}
      </SelectField>
      <div className="grid grid-cols-2 gap-3">
        <MoneyField label="Price asked" {...rupees("asked")} />
        <MoneyField label="Paid" optional {...rupees("paid")} />
        <TextField label="City" maxLength={80} {...field("city")} />
        <TextField label="Area" optional maxLength={80} {...field("area")} />
      </div>
      <TextField
        label="Date on the quote"
        type="date"
        min="2000-01-01"
        max={todayInIndia()}
        {...field("date")}
      />
      <div className="grid grid-cols-2 gap-3">
        <TextField label="AC brand" optional maxLength={80} {...field("brand")} />
        <SelectField label="AC size" optional {...field("size")}>
          <option value="">Not known</option>
          {SIZES.map((size) => (
            <option key={size} value={size}>
              {size} ton
            </option>
          ))}
        </SelectField>
      </div>
      <FormError error={add.error} />
      <Button type="submit" size="lg" aria-disabled={isBusy}>
        {isBusy ? "Adding…" : "Add the price"}
      </Button>
    </form>
  );
}
