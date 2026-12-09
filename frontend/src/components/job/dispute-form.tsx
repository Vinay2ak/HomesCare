"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { FormError, TextAreaField } from "@/components/form";
import { PhotoUploader } from "@/components/photo-uploader";
import { Button } from "@/components/ui/button";
import { createIdempotencyKey, escrow as escrowApi } from "@/lib/api-client";
import { refreshRepairs } from "@/lib/queries";
import { uploadPhoto } from "@/lib/upload";
import { usePhotoUploads } from "@/lib/use-photo-uploads";

interface DisputeFormProps {
  escrowId: string;
  onRaised: () => void;
}

export function DisputeForm({ escrowId, onRaised }: DisputeFormProps) {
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
    if (reason.trim().length < 3) return "Say what is wrong in a few words.";
    if (photos.photos.length === 0) return "Add at least one photo of the problem.";
    if (photos.isUploading) return "Wait for the photos to upload.";
    if (photos.hasFailed) return "A photo didn't upload. Retry or remove it.";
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
        label="What is wrong?"
        placeholder="The main board still trips when the geyser is on"
        rows={3}
        maxLength={4000}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
      <PhotoUploader label="Photos of the problem" uploads={photos} />
      <div className="grid gap-3">
        <p role="alert" className="text-sm text-crimson empty:hidden">
          {hasTried && findProblem()}
        </p>
        <FormError error={dispute.error} />
        <Button type="submit" size="lg" aria-disabled={dispute.isPending}>
          {dispute.isPending ? "Holding…" : "Hold the payment"}
        </Button>
      </div>
    </form>
  );
}
