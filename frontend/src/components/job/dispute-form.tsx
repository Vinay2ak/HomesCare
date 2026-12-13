"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { FormError, TextAreaField } from "@/components/form";
import { PhotoUploader } from "@/components/photo-uploader";
import { Button } from "@/components/ui/button";
import { createIdempotencyKey, escrow as escrowApi } from "@/lib/api-client";
import { refreshRepairs } from "@/lib/queries";
import { uploadPhoto } from "@/lib/upload";
import { useText } from "@/lib/use-language";
import { usePhotoUploads } from "@/lib/use-photo-uploads";

interface DisputeFormProps {
  escrowId: string;
  onRaised: () => void;
}

export function DisputeForm({ escrowId, onRaised }: DisputeFormProps) {
  const t = useText();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");
  const [hasTried, setHasTried] = useState(false);
  const [idempotencyKey] = useState(createIdempotencyKey);
  const photos = usePhotoUploads(
    (file, onProgress) => uploadPhoto(file, "DIAGNOSIS", onProgress),
    5,
  );
  const dispute = useMutation({
    mutationFn: () =>
      escrowApi.post("/escrow/{escrow_id}/dispute", {
        path: { escrow_id: escrowId },
        body: { reason: reason.trim(), evidence_keys: photos.keys },
        idempotencyKey,
      }),
    onSuccess: onRaised,
    // Also after an error: if only the answer was lost, the page now shows the dispute.
    onSettled: () => refreshRepairs(queryClient),
  });

  function findProblem(): string | null {
    if (reason.trim().length < 3)
      return t("Say what is wrong in a few words.", "कुछ शब्दों में बताएँ कि क्या ग़लत है।");
    if (photos.photos.length === 0)
      return t("Add at least one photo of the problem.", "ख़राबी की कम से कम एक फ़ोटो जोड़ें।");
    if (photos.isUploading) return t("Wait for the photos to upload.", "फ़ोटो जाने तक रुकें।");
    if (photos.hasFailed)
      return t("A photo didn't upload. Retry or remove it.", "एक फ़ोटो नहीं गई। फिर भेजें या हटाएँ।");
    return null;
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (dispute.isPending) return;
    setHasTried(true);
    if (!findProblem()) dispute.mutate();
  }

  return (
    <form onSubmit={submit} noValidate className="grid gap-5">
      <TextAreaField
        label={t("What is wrong?", "क्या ग़लत है?")}
        placeholder={t(
          "The main board still trips when the geyser is on",
          "गीज़र चलाते ही मेन बोर्ड अब भी ट्रिप होता है",
        )}
        rows={3}
        maxLength={4000}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <PhotoUploader label={t("Photos of the problem", "ख़राबी की फ़ोटो")} uploads={photos} />
      <div className="grid gap-3">
        <p role="alert" className="text-sm text-crimson empty:hidden">
          {hasTried && findProblem()}
        </p>
        <FormError error={dispute.error} />
        <Button type="submit" size="lg" aria-disabled={dispute.isPending}>
          {dispute.isPending ? t("Holding…", "रोका जा रहा है…") : t("Hold the payment", "भुगतान रोकें")}
        </Button>
      </div>
    </form>
  );
}
