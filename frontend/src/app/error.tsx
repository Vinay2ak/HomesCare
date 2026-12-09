"use client";

import { ErrorScreen } from "@/components/error-screen";
import { Button } from "@/components/ui/button";

export default function PageError() {
  return (
    <ErrorScreen
      title="Something went wrong"
      // A full load, which also helps when the app was updated while it was open.
      action={<Button onClick={() => window.location.reload()}>Try again</Button>}
    >
      Nothing you saved is lost. Load the page again.
    </ErrorScreen>
  );
}
