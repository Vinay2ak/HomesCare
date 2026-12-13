"use client";

import { useQuery } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useEffect } from "react";
import { ListSkeleton, LoadError, NotFound } from "@/components/page";
import { core, isMissing } from "@/lib/api-client";
import { useText } from "@/lib/use-language";

/** Where a printed QR tag leads: on to the appliance in its home. */
export default function ScannedTagPage() {
  const t = useText();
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
      <NotFound title={t("This tag isn't yours", "यह टैग आपका नहीं है")}>
        {t(
          "Only the owner of the home can open the record behind a tag.",
          "टैग का रिकॉर्ड सिर्फ़ घर का मालिक खोल सकता है।",
        )}
      </NotFound>
    );
  }
  if (asset.isError) {
    return <LoadError error={asset.error} onRetry={() => void asset.refetch()} />;
  }
  return <ListSkeleton rows={3} />;
}
