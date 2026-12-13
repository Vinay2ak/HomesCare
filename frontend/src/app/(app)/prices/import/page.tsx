"use client";

import { Download } from "lucide-react";
import { BackLink, PageHeading } from "@/components/page";
import { ImportPrices } from "@/components/prices/import-prices";
import { Button } from "@/components/ui/button";
import { downloadEmptyFile, FILE_COLUMNS, PRICED_ITEMS } from "@/lib/price-file";
import { QUOTE_ITEMS } from "@/lib/quote-items";

export default function ImportPricesPage() {
  return (
    <>
      <BackLink href="/prices">Price book</BackLink>
      <PageHeading title="Import prices" />
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <div className="min-w-0 lg:sticky lg:top-21">
          <ImportPrices />
        </div>
        <section className="min-w-0 rounded-2xl border bg-card p-5 sm:p-6">
          <h2 className="text-lg">How to fill in the file</h2>
          <p className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
            Open the empty file in Excel or Google Sheets. Write one price in each row, only from
            real bills and quotes, then save it as CSV.
          </p>
          <Button variant="outline" className="mt-4" onClick={downloadEmptyFile}>
            <Download />
            Download the empty file
          </Button>
          <Terms
            title="Columns every row needs"
            terms={FILE_COLUMNS.filter(({ required }) => required)}
          />
          <Terms
            title="Columns you may leave empty"
            terms={FILE_COLUMNS.filter(({ required }) => !required)}
          />
          <Terms
            title="Item codes"
            terms={PRICED_ITEMS.map((item) => ({ name: item, help: QUOTE_ITEMS.en[item] }))}
          />
        </section>
      </div>
    </>
  );
}

function Terms({ title, terms }: { title: string; terms: { name: string; help: string }[] }) {
  return (
    <>
      <h3 className="mt-7 text-base">{title}</h3>
      <dl className="mt-2 divide-y text-[15px] leading-6">
        {terms.map(({ name, help }) => (
          <div key={name} className="grid gap-x-4 py-2.5 sm:grid-cols-[9rem_minmax(0,1fr)]">
            <dt className="figure text-sm leading-6 select-all">{name}</dt>
            <dd>{help}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
