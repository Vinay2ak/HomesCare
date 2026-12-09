import Link from "next/link";
import { ErrorScreen } from "@/components/error-screen";
import { Button } from "@/components/ui/button";

export default function PageNotFound() {
  return (
    <ErrorScreen
      title="This page doesn't exist"
      action={
        <Button asChild>
          <Link href="/">Go to the start page</Link>
        </Button>
      }
    >
      Part of the link may be missing, or the page has moved.
    </ErrorScreen>
  );
}
