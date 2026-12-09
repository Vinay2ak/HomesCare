"use client";

import { ErrorScreen } from "@/components/error-screen";
import { Button } from "@/components/ui/button";

export default function PassportError() {
  return (
    <ErrorScreen
      title="We can't open this passport right now"
      action={<Button onClick={() => window.location.reload()}>Try again</Button>}
    >
      The link is fine. Please try again in a moment.
    </ErrorScreen>
  );
}
