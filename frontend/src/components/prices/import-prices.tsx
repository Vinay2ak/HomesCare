"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { FileSpreadsheet, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { FormError } from "@/components/form";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import type { PriceImportReport } from "@/types/api";

const MAX_CHARACTERS = 1_000_000;
const prices = (count: number) => (count === 1 ? "1 price" : `${count} prices`);

/** Choose a file, see what it would add or what is wrong in it, then add it. */
export function ImportPrices() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [isTooLarge, setIsTooLarge] = useState(false);

  const check = useMutation({
    mutationFn: (csv: string) =>
      core.post("/price-book/import", { body: { csv, check_only: true } }),
  });
  const add = useMutation({
    mutationFn: (csv: string) =>
      core.post("/price-book/import", { body: { csv, check_only: false } }),
    onSuccess: async (report) => {
      await queryClient.invalidateQueries({ queryKey: ["prices"] });
      toast.success(`${prices(report.new)} added`);
      router.push("/prices");
    },
  });
  const isAdding = add.isPending || add.isSuccess;

  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    add.reset();
    check.reset();
    const tooLarge = chosen.size > MAX_CHARACTERS;
    setIsTooLarge(tooLarge);
    const csv = tooLarge ? "" : await chosen.text();
    setFile({ name: chosen.name, csv });
    // An empty file is reported like a file without rows.
    if (!tooLarge) check.mutate(csv || " ");
  }

  const report = check.data;
  return (
    <section className="rounded-2xl border bg-card p-5 sm:p-6">
      <input
        ref={input}
        type="file"
        accept=".csv,text/csv"
        aria-label="Price file"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          void choose(event.target.files?.[0]);
          // So that the same file can be chosen again after it was corrected.
          event.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="flex w-full flex-col items-center gap-3 rounded-xl border border-dashed border-input px-5 py-9 text-center transition-colors hover:border-foreground"
      >
        <FileSpreadsheet className="size-7" />
        <span className="text-[15px] font-medium wrap-anywhere">
          {file ? file.name : "Choose a CSV file"}
        </span>
        <span className="text-sm text-muted-foreground">
          {file ? "Choose another file" : "Nothing is added until you have seen what is in it."}
        </span>
      </button>
      <AnimatePresence mode="wait" initial={false}>
        {report && (
          <motion.div
            key={file?.csv}
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.16, ease: "easeOut" }}
            className="mt-5"
          >
            <Report report={report} />
            {report.problem_count === 0 && report.new > 0 && (
              <Button
                size="lg"
                className="mt-5 w-full"
                aria-disabled={isAdding}
                onClick={() => !isAdding && file && add.mutate(file.csv)}
              >
                {isAdding ? "Adding…" : `Add ${prices(report.new)}`}
              </Button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      <div role="status" className="mt-4 text-sm text-muted-foreground empty:hidden">
        {check.isPending && "Reading the file…"}
      </div>
      <div className="mt-4 empty:hidden">
        {isTooLarge && (
          <p role="alert" className="text-sm text-crimson">
            This file is larger than 1 MB. Split it into smaller ones.
          </p>
        )}
        {(check.error ?? add.error) && <FormError error={check.error ?? add.error} />}
      </div>
    </section>
  );
}

function Report({ report }: { report: PriceImportReport }) {
  const { already_there, new: fresh, problem_count, problems, unused_columns } = report;
  return (
    <div role="status" className="grid gap-2 text-[15px] leading-6">
      {problem_count > 0 ? (
        <>
          <h2 className="text-lg">Correct the file first</h2>
          <p className="text-muted-foreground">
            Nothing has been added. Change these cells, save the file and choose it again.
          </p>
          <ul className="mt-1 divide-y rounded-xl border">
            {problems.map(({ row, column, message }) => (
              <li key={`${row}-${column}`} className="flex gap-3 px-4 py-3">
                <TriangleAlert className="mt-1 size-4 shrink-0 text-terracotta" />
                <span className="min-w-0 wrap-anywhere">
                  <span className="font-medium">
                    Row {row}
                    {column && `, ${column}`}
                  </span>
                  <span className="block text-sm leading-5 text-muted-foreground">{message}</span>
                </span>
              </li>
            ))}
          </ul>
          {problem_count > problems.length && (
            <p className="text-muted-foreground">And {problem_count - problems.length} more.</p>
          )}
        </>
      ) : (
        <>
          <h2 className="text-lg">
            {fresh ? `${prices(fresh)} ready to add` : "Nothing new in this file"}
          </h2>
          {already_there > 0 && (
            <p className="text-muted-foreground">
              {prices(already_there)} {already_there === 1 ? "is" : "are"} already in the book and
              will not be added twice.
            </p>
          )}
        </>
      )}
      {unused_columns.length > 0 && (
        <p className="wrap-anywhere text-muted-foreground">
          Columns that are not used: {unused_columns.join(", ")}.
        </p>
      )}
    </div>
  );
}
