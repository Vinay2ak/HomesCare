"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { ListSkeleton, LoadError, NotFound } from "@/components/page";
import { core, isMissing } from "@/lib/api-client";

/** Where a printed QR tag leads: on to the appliance in its home. */
export default function ScannedTagPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const asset = useQuery({
    queryKey: ["homes", "qr", token],
    queryFn: ({ signal }) =>
      core.get("/assets/qr/{qr_code_token}", { path: { qr_code_token: token }, signal }),
  });

  useEffect(() => {
    if (asset.data) router.replace(`/homes/${asset.data.home_id}?asset=${asset.data.id}`);
  }, [asset.data, router]);

  if (isMissing(asset.error)) {
    return (
      <NotFound title="This tag isn't yours">
        Only the owner of the home can open the record behind a tag.
      </NotFound>
    );
  }
  if (asset.isError) {
    return <LoadError error={asset.error} onRetry={() => void asset.refetch()} />;
  }
  return <ListSkeleton rows={3} />;
}
