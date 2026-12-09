"use client";

import "./globals.css";
import { ErrorScreen } from "@/components/error-screen";
import { Button } from "@/components/ui/button";

/** Replaces the root layout when that is what failed. */
export default function GlobalError() {
  return (
    <html lang="en">
      <body>
        <title>HomeCare OS</title>
        <ErrorScreen
          title="Something went wrong"
          action={<Button onClick={() => window.location.reload()}>Try again</Button>}
        >
          Nothing you saved is lost. Load the page again.
        </ErrorScreen>
      </body>
    </html>
  );
}
