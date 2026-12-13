"use client";

import { AirVent, Droplets, type LucideIcon, Refrigerator, Zap } from "lucide-react";
import { type FormEvent, useState } from "react";
import { assetName } from "@/components/asset";
import { FormError, SelectField, TextAreaField } from "@/components/form";
import { PhotoUploader } from "@/components/photo-uploader";
import { Button } from "@/components/ui/button";
import { assetIdOf, type Issue, isComplete } from "@/lib/issue";
import type { Text } from "@/lib/language";
import { useLanguage, useText } from "@/lib/use-language";
import type { PhotoUploads } from "@/lib/use-photo-uploads";
import { cn } from "@/lib/utils";
import type { AssetCategory, HomeDetail } from "@/types/api";

const PILLS: { label: Text; icon: LucideIcon; value: AssetCategory; covers: AssetCategory[] }[] = [
  { label: { en: "AC", hi: "AC" }, icon: AirVent, value: "AC", covers: ["AC"] },
  {
    label: { en: "Plumbing", hi: "प्लंबिंग" },
    icon: Droplets,
    value: "PLUMBING",
    covers: ["PLUMBING"],
  },
  {
    label: { en: "Electrical", hi: "बिजली" },
    icon: Zap,
    value: "ELECTRICAL_DB",
    covers: ["ELECTRICAL_DB"],
  },
  // Choosing the geyser or water purifier itself gives the exact type.
  {
    label: { en: "Appliance", hi: "उपकरण" },
    icon: Refrigerator,
    value: "OTHER",
    covers: ["OTHER", "GEYSER", "RO"],
  },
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
  const t = useText();
  const [language] = useLanguage();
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
    if (!issue.category)
      return t("Choose what kind of problem it is.", "चुनें कि किस तरह की ख़राबी है।");
    if (needsPhotos && uploads) {
      if (uploads.isUploading)
        return t("Wait a moment for the photos to finish uploading.", "फ़ोटो जाने तक ज़रा रुकें।");
      if (uploads.hasFailed)
        return t(
          "One photo didn't upload. Retry it or remove it.",
          "एक फ़ोटो नहीं गई। फिर भेजें या हटाएँ।",
        );
      if (uploads.keys.length === 0)
        return t("Add at least one photo of the problem.", "ख़राबी की कम से कम एक फ़ोटो जोड़ें।");
    }
    if (!isComplete(issue))
      return t("Describe the problem in a few words.", "ख़राबी कुछ शब्दों में बताएँ।");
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
        <legend className="mb-2 text-sm font-medium">
          {t("What kind of problem is it?", "किस तरह की ख़राबी है?")}
        </legend>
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
                {t(label)}
              </button>
            );
          })}
        </div>
      </fieldset>

      {(home.assets.length > 0 || home.rooms.length > 0) && (
        <SelectField
          label={t("Where is it?", "कहाँ है?")}
          optional
          value={issue.place}
          onChange={(event) => choosePlace(event.target.value)}
        >
          <option value="">{t("Not sure, or not listed", "पता नहीं, या सूची में नहीं")}</option>
          {home.rooms.map((room) => (
            <optgroup key={room.id} label={room.name}>
              {home.assets
                .filter((asset) => asset.room_id === room.id)
                .map((asset) => (
                  <option key={asset.id} value={`asset:${asset.id}`}>
                    {assetName(asset, language)}
                  </option>
                ))}
              <option value={`room:${room.id}`}>
                {t(`Something else in ${room.name}`, `${room.name} में कुछ और`)}
              </option>
            </optgroup>
          ))}
          {home.assets
            .filter((asset) => asset.room_id === null)
            .map((asset) => (
              <option key={asset.id} value={`asset:${asset.id}`}>
                {assetName(asset, language)}
              </option>
            ))}
        </SelectField>
      )}

      {uploads && (
        <PhotoUploader
          label={t("Photos of the problem", "ख़राबी की फ़ोटो")}
          hint={t(
            `Up to ${uploads.max}. One close-up and one from further back work best.`,
            `${uploads.max} तक। एक पास से और एक थोड़ा दूर से सबसे अच्छी रहती है।`,
          )}
          uploads={uploads}
        />
      )}

      <TextAreaField
        label={t("What is happening?", "क्या हो रहा है?")}
        placeholder={t(
          "AC blowing warm air, showing E4 error code",
          "AC गर्म हवा दे रहा है, E4 एरर दिख रहा है",
        )}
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
            {t("Skip the check and find a technician", "जाँच छोड़ें और टेक्नीशियन चुनें")}
          </Button>
        )}
      </div>
    </form>
  );
}
