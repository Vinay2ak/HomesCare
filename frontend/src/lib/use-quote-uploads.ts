import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api-client";
import { quoteUploadsQuery } from "@/lib/quote-link";
import { dropPending, listPending, type PendingFile } from "@/lib/quote-pending";
import { errorCodeOf } from "@/lib/quote-text";
import { keepSending, startSending } from "@/lib/quote-transfer";
import type { QuoteFilePurpose } from "@/types/api";

export interface Sending {
  share: number;
  errorCode: string | null;
}

type ByPurpose<T> = Partial<Record<QuoteFilePurpose, T>>;

/** Runs the uploads of all three steps, and continues unfinished ones when the page opens. */
export function useQuoteUploads(deviceKey: string) {
  const queryClient = useQueryClient();
  const [sending, setSending] = useState<ByPurpose<Sending>>({});
  // What "Try again" repeats.
  const retries = useRef<ByPurpose<() => Promise<void>>>({});

  const put = useCallback(
    (purpose: QuoteFilePurpose, value?: Sending) =>
      setSending((all) => ({ ...all, [purpose]: value })),
    [],
  );

  const run = useCallback(
    async (purpose: QuoteFilePurpose, work: () => Promise<void>) => {
      const refresh = () =>
        queryClient.invalidateQueries({ queryKey: quoteUploadsQuery(deviceKey).queryKey });
      retries.current[purpose] = work;
      put(purpose, { share: 0, errorCode: null });
      try {
        await work();
        await refresh();
        put(purpose);
      } catch (error) {
        put(purpose, { share: 0, errorCode: errorCodeOf(error) });
        void refresh();
      }
    },
    [deviceKey, put, queryClient],
  );

  const resume = useCallback(
    (item: PendingFile) =>
      run(item.purpose, async () => {
        try {
          await keepSending(item, (share) => put(item.purpose, { share, errorCode: null }));
        } catch (error) {
          // Removed, or replaced on this phone: there is nothing left to continue.
          if (!(error instanceof ApiError && error.status === 404)) throw error;
          await dropPending(item.id);
        }
      }),
    [put, run],
  );

  const sendFile = (purpose: QuoteFilePurpose, file: Blob, code: string | null) => {
    const onProgress = (share: number) => put(purpose, { share, errorCode: null });
    void run(purpose, () =>
      startSending({
        deviceKey,
        purpose,
        file,
        code,
        onProgress,
        onStart: (item) => {
          retries.current[purpose] = () => keepSending(item, onProgress);
        },
      }),
    );
  };

  const hasResumed = useRef(false);
  useEffect(() => {
    if (hasResumed.current) return;
    hasResumed.current = true;
    void listPending().then((items) => {
      for (const item of items) {
        if (item.deviceKey === deviceKey) void resume(item);
      }
    });
  }, [deviceKey, resume]);

  return {
    sending,
    sendFile,
    retry: (purpose: QuoteFilePurpose) => {
      const work = retries.current[purpose];
      if (work) void run(purpose, work);
    },
  };
}
