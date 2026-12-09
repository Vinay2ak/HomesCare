import Link from "next/link";
import { ErrorScreen } from "@/components/error-screen";
import { Button } from "@/components/ui/button";

export default function PassportNotFound() {
  return (
    <ErrorScreen
      title="This passport doesn't exist"
      action={
        <Button asChild variant="outline">
          <Link href="/">What is HomeCare OS?</Link>
        </Button>
      }
    >
      Part of the link may be missing. Ask the person who sent it to share it again.
    </ErrorScreen>
  );
}
