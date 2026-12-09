"use client";

import { AirVent, Droplets, type LucideIcon, Refrigerator, Zap } from "lucide-react";
import { type FormEvent, useState } from "react";
import { assetName } from "@/components/asset";
import { FormError, SelectField, TextAreaField } from "@/components/form";
import { PhotoUploader } from "@/components/photo-uploader";
import { Button } from "@/components/ui/button";
import { assetIdOf, type Issue, isComplete } from "@/lib/issue";
import type { PhotoUploads } from "@/lib/use-photo-uploads";
import { cn } from "@/lib/utils";
import type { AssetCategory, HomeDetail } from "@/types/api";

const PILLS: { label: string; icon: LucideIcon; value: AssetCategory; covers: AssetCategory[] }[] =
  [
    { label: "AC", icon: AirVent, value: "AC", covers: ["AC"] },
    { label: "Plumbing", icon: Droplets, value: "PLUMBING", covers: ["PLUMBING"] },
    { label: "Electrical", icon: Zap, value: "ELECTRICAL_DB", covers: ["ELECTRICAL_DB"] },
    // Choosing the geyser or water purifier itself gives the exact type.
    { label: "Appliance", icon: Refrigerator, value: "OTHER", covers: ["OTHER", "GEYSER", "RO"] },
  ];

interface CaptureStepProps {
  home: HomeDetail;
  issue: Issue;
  onChange: (issue: Issue) => void;
  /** Left out when there is no AI check to show photos to. */
  uploads?: PhotoUploads;
  submitLabel: string;
  isPending?: boolean;
  error?: Error | null;
  onSubmit: () => void;
  /** Go on without the AI. */
  onSkip?: () => void;
}

export function CaptureStep({
  home,
  issue,
  onChange,
  uploads,
  submitLabel,
  isPending,
  error = null,
  onSubmit,
  onSkip,
}: CaptureStepProps) {
  // Set by the first attempt to go on. From then the message follows the form.
  const [attempt, setAttempt] = useState<"check" | "skip" | null>(null);

  function choosePlace(place: string) {
    const asset = home.assets.find(({ id }) => id === assetIdOf({ ...issue, place }));
    onChange({ ...issue, place, category: asset?.category ?? issue.category });
  }

  function chooseCategory(category: AssetCategory) {
    // A type that does not fit the chosen appliance means it was the wrong one.
    onChange({ ...issue, category, place: assetIdOf(issue) ? "" : issue.place });
  }

  /** The first thing missing, in the order of the form. */
  function findProblem(needsPhotos: boolean): string | null {
    if (!issue.category) return "Choose what kind of problem it is.";
    if (needsPhotos && uploads) {
      if (uploads.isUploading) return "Wait a moment for the photos to finish uploading.";
      if (uploads.hasFailed) return "One photo didn't upload. Retry it or remove it.";
      if (uploads.keys.length === 0) return "Add at least one photo of the problem.";
    }
    if (!isComplete(issue)) return "Describe the problem in a few words.";
    return null;
  }

  const problem = attempt && findProblem(attempt === "check");

  function proceed(how: "check" | "skip", next: () => void) {
    setAttempt(how);
    if (!findProblem(how === "check")) next();
  }

  return (
    <form
      noValidate
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!isPending) proceed("check", onSubmit);
      }}
      className="grid gap-7"
    >
      <fieldset>
        <legend className="mb-2 text-sm font-medium">What kind of problem is it?</legend>
        <div className="flex flex-wrap gap-2.5">
          {PILLS.map(({ label, icon: Icon, value, covers }) => {
            const active = issue.category !== null && covers.includes(issue.category);
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => !active && chooseCategory(value)}
                className={cn(
                  "inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[15px] font-medium transition-colors",
                  active
                    ? "border-foreground bg-foreground text-background"
                    : "border-input bg-card hover:border-foreground/40",
                )}
              >
                <Icon className="size-[18px]" />
                {label}
              </button>
            );
          })}
        </div>
      </fieldset>

      {(home.assets.length > 0 || home.rooms.length > 0) && (
        <SelectField
          label="Where is it?"
          optional
          value={issue.place}
          onChange={(event) => choosePlace(event.target.value)}
        >
          <option value="">Not sure, or not listed</option>
          {home.rooms.map((room) => (
            <optgroup key={room.id} label={room.name}>
              {home.assets
                .filter((asset) => asset.room_id === room.id)
                .map((asset) => (
                  <option key={asset.id} value={`asset:${asset.id}`}>
                    {assetName(asset)}
                  </option>
                ))}
              <option value={`room:${room.id}`}>Something else in {room.name}</option>
            </optgroup>
          ))}
          {home.assets
            .filter((asset) => asset.room_id === null)
            .map((asset) => (
              <option key={asset.id} value={`asset:${asset.id}`}>
                {assetName(asset)}
              </option>
            ))}
        </SelectField>
      )}

      {uploads && (
        <PhotoUploader
          label="Photos of the problem"
          hint={`Up to ${uploads.max}. One close-up and one from further back work best.`}
          uploads={uploads}
        />
      )}

      <TextAreaField
        label="What is happening?"
        placeholder="AC blowing warm air, showing E4 error code"
        rows={3}
        maxLength={1500}
        value={issue.description}
        onChange={(event) => onChange({ ...issue, description: event.target.value })}
      />

      <div className="grid gap-3">
        <p role="alert" className="text-sm text-crimson empty:hidden">
          {problem}
        </p>
        <FormError error={error} />
        <Button type="submit" size="lg" aria-disabled={isPending}>
          {submitLabel}
        </Button>
        {onSkip && (
          <Button type="button" variant="ghost" onClick={() => proceed("skip", onSkip)}>
            Skip the check and find a technician
          </Button>
        )}
      </div>
    </form>
  );
}
