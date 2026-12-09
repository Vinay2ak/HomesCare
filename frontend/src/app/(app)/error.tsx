"use client";

import { EmptyState } from "@/components/page";
import { Button } from "@/components/ui/button";

/** Keeps the navigation, so people can go elsewhere. */
export default function AppError() {
  return (
    <EmptyState
      title="Something went wrong"
      action={<Button onClick={() => window.location.reload()}>Try again</Button>}
    >
      Nothing you saved is lost. Load the page again.
    </EmptyState>
  );
}
