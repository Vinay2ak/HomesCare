"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useState } from "react";
import { Modal } from "@/components/modal";
import { PageHeading } from "@/components/page";
import { AddPrice } from "@/components/prices/add-price";
import { PriceList } from "@/components/prices/price-list";
import { RangeList } from "@/components/prices/range-list";
import { Segmented } from "@/components/segmented";
import { Button } from "@/components/ui/button";
import { priceBookQuery } from "@/lib/queries";

type View = "ranges" | "waiting" | "all";

export default function PricesPage() {
  const [view, setView] = useState<View>("ranges");
  const [isAdding, setIsAdding] = useState(false);
  const waiting = useQuery(priceBookQuery(null)).data?.waiting ?? 0;
  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-x-6">
        <PageHeading title="Price book" />
        <div className="mb-6 flex gap-2">
          <Button asChild variant="outline">
            <Link href="/prices/import">Import a file</Link>
          </Button>
          <Button onClick={() => setIsAdding(true)}>Add a price</Button>
        </div>
      </div>
      <Segmented<View>
        label="What to show"
        options={[
          { value: "ranges", label: "Fair ranges" },
          { value: "waiting", label: waiting ? `To check (${waiting})` : "To check" },
          { value: "all", label: "All prices" },
        ]}
        value={view}
        onChange={setView}
      />
      {view === "ranges" ? (
        <RangeList />
      ) : (
        <PriceList key={view} onlyWaiting={view === "waiting"} />
      )}
      <Modal
        open={isAdding}
        onOpenChange={setIsAdding}
        title="Add a price"
        description="Only a real one, from a bill or a written quote."
      >
        <AddPrice onDone={() => setIsAdding(false)} />
      </Modal>
    </>
  );
}
