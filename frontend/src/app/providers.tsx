"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "framer-motion";
import { useEffect, useState } from "react";
import { Toaster } from "@/components/ui/sonner";
import { ApiError } from "@/lib/api-client";
import { restoreSession, watchOtherTabs } from "@/lib/auth";
import { useAuthStore } from "@/stores/auth-store";

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Retrying a 4xx gives the same answer.
        retry: (failures, error) =>
          failures < 2 && !(error instanceof ApiError && error.isClientError),
      },
    },
  });
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createQueryClient);

  useEffect(() => {
    void restoreSession();
    return watchOtherTabs();
  }, []);

  // One person's data must not be shown to the next on a shared device.
  useEffect(
    () =>
      useAuthStore.subscribe((state, previous) => {
        if (state.user?.id !== previous.user?.id) queryClient.clear();
      }),
    [queryClient],
  );

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
      <Toaster position="top-center" />
    </QueryClientProvider>
  );
}
