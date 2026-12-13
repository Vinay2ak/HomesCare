"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import { assetName } from "@/components/asset";
import { FeeNote } from "@/components/fees/fee-note";
import { FormError, SelectField, TextField } from "@/components/form";
import { Modal } from "@/components/modal";
import { ListSkeleton, LoadError } from "@/components/page";
import { ConsentBox } from "@/components/privacy/consent-box";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import { agreedText } from "@/lib/privacy-text";
import { homeQuery, homesQuery } from "@/lib/queries";
import { useLanguage, useText } from "@/lib/use-language";
import { useAuthStore } from "@/stores/auth-store";
import { useHomeStore } from "@/stores/home-store";
import type { AcType, Asset, HomeDetail } from "@/types/api";

const NEW_AC = "new";
const TONNAGES = [0.8, 1, 1.2, 1.5, 1.8, 2, 2.5, 3];
const OLDEST_AC_YEARS = 20;

interface StartQuoteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function StartQuote({ open, onOpenChange }: StartQuoteProps) {
  const t = useText();
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t("Start a Quote Check", "कोटेशन चेक शुरू करें")}
      description={t(
        "Tell us about the AC. You then get a link for the technician, who adds the quote and photos. A reviewer checks the price.",
        "AC के बारे में बताएँ। फिर टेक्नीशियन के लिए लिंक मिलेगा, जिसमें वह कोटेशन और फ़ोटो जोड़ेगा। जाँचकर्ता कीमत देखेगा।",
      )}
    >
      <ChooseHome />
    </Modal>
  );
}

function ChooseHome() {
  const t = useText();
  const selectedId = useHomeStore((state) => state.selectedId);
  const homes = useQuery(homesQuery);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const homeId =
    chosenId ?? homes.data?.find(({ id }) => id === selectedId)?.id ?? homes.data?.[0]?.id ?? null;

  if (homes.isPending) return <ListSkeleton rows={3} />;
  if (homes.isError) {
    return <LoadError error={homes.error} onRetry={() => void homes.refetch()} />;
  }
  if (!homeId) {
    return (
      <p className="text-[15px] leading-6">
        {t(
          "Add the home first, from your dashboard. Then you can check a quote for its AC.",
          "पहले घर के पेज से घर जोड़ें। फिर उसके AC का कोटेशन जाँच सकते हैं।",
        )}
      </p>
    );
  }
  return (
    <div className="grid gap-4">
      {homes.data.length > 1 && (
        <SelectField
          label={t("Home", "घर")}
          value={homeId}
          onChange={(event) => setChosenId(event.target.value)}
        >
          {homes.data.map((home) => (
            <option key={home.id} value={home.id}>
              {home.nickname}, {home.city}
            </option>
          ))}
        </SelectField>
      )}
      <ChooseAc key={homeId} homeId={homeId} />
    </div>
  );
}

function ChooseAc({ homeId }: { homeId: string }) {
  const home = useQuery(homeQuery(homeId));
  if (home.isPending) return <ListSkeleton rows={3} />;
  if (home.isError) return <LoadError error={home.error} onRetry={() => void home.refetch()} />;
  return <QuoteForm home={home.data} />;
}

/** What is already known about an AC, so that nobody types it twice. */
function knownDetails(ac: Asset | undefined) {
  const bought = ac?.purchase_year ?? (ac?.purchase_date ? ac.purchase_date.slice(0, 4) : "");
  return {
    ac_type: ac?.ac_type ?? "",
    tonnage: ac?.tonnage ? String(ac.tonnage) : "",
    inverter: ac?.is_inverter == null ? "" : ac.is_inverter ? "yes" : "no",
    year: String(bought),
  };
}

function QuoteForm({ home }: { home: HomeDetail }) {
  const t = useText();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [language] = useLanguage();
  const { user, setUser } = useAuthStore();
  // Asked once, and again only if it was taken back in Account.
  const needsConsent = !user?.allows_home_media;
  const [allowsMedia, setAllowsMedia] = useState(false);
  const acs = home.assets.filter(({ category }) => category === "AC");
  const [acId, setAcId] = useState(acs[0]?.id ?? NEW_AC);
  const [brand, setBrand] = useState("");
  const [form, setForm] = useState(() => knownDetails(acs[0]));
  // Kept if starting the check then fails, so that a retry does not add the AC again.
  const addedAc = useRef<{ brand: string; id: string } | null>(null);

  const roomOf = (ac: Asset) => home.rooms.find(({ id }) => id === ac.room_id)?.name;
  const thisYear = new Date().getFullYear();
  const known = Number(form.year);
  const years = Array.from({ length: OLDEST_AC_YEARS + 1 }, (_, age) => thisYear - age);
  if (known && !years.includes(known)) years.push(known);

  const field = (name: keyof typeof form) => ({
    value: form[name],
    onChange: (event: { target: { value: string } }) =>
      setForm((current) => ({ ...current, [name]: event.target.value })),
  });

  async function resolveAc(): Promise<string> {
    if (acId !== NEW_AC) return acId;
    const name = brand.trim();
    if (addedAc.current?.brand !== name) {
      const ac = await core.post("/homes/{home_id}/assets", {
        path: { home_id: home.id },
        body: { category: "AC", brand: name, health_status: "NEEDS_REPAIR" },
      });
      addedAc.current = { brand: name, id: ac.id };
    }
    return addedAc.current.id;
  }

  const start = useMutation({
    mutationFn: async () => {
      if (needsConsent) {
        const body = { kind: "HOME_MEDIA" as const, ...agreedText(language) };
        setUser(await core.post("/me/consents", { body }));
      }
      return core.post("/quote-checks", {
        body: {
          home_id: home.id,
          asset_id: await resolveAc(),
          ac_type: form.ac_type as AcType,
          tonnage: Number(form.tonnage),
          is_inverter: form.inverter === "yes",
          purchase_year: Number(form.year),
        },
      });
    },
    onSuccess: (quote) => router.push(`/quotes/${quote.id}`),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ["quotes"] }),
        queryClient.invalidateQueries({ queryKey: ["homes"] }),
      ]),
  });
  // Until the next page opens, the button must not start a second check.
  const isBusy = start.isPending || start.isSuccess;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!isBusy) start.mutate();
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      {acs.length > 0 && (
        <SelectField
          label={t("Which AC?", "कौन सा AC?")}
          value={acId}
          onChange={(event) => {
            setAcId(event.target.value);
            setForm(knownDetails(acs.find(({ id }) => id === event.target.value)));
          }}
        >
          {acs.map((ac) => (
            <option key={ac.id} value={ac.id}>
              {[assetName(ac, language), roomOf(ac)].filter(Boolean).join(", ")}
            </option>
          ))}
          <option value={NEW_AC}>{t("Another AC", "कोई दूसरा AC")}</option>
        </SelectField>
      )}
      {acId === NEW_AC && (
        <TextField
          label={t("Brand", "ब्रांड")}
          placeholder="Voltas"
          maxLength={80}
          value={brand}
          onChange={(event) => setBrand(event.target.value)}
        />
      )}
      <div className="grid grid-cols-2 gap-4">
        <SelectField label={t("Type", "प्रकार")} {...field("ac_type")}>
          <Placeholder />
          <option value="SPLIT">{t("Split", "स्प्लिट")}</option>
          <option value="WINDOW">{t("Window", "विंडो")}</option>
        </SelectField>
        <SelectField label={t("Size", "साइज़")} {...field("tonnage")}>
          <Placeholder />
          {TONNAGES.map((tons) => (
            <option key={tons} value={tons}>
              {tons} {t("ton", "टन")}
            </option>
          ))}
        </SelectField>
        <SelectField label={t("Inverter AC", "इन्वर्टर AC")} {...field("inverter")}>
          <Placeholder />
          <option value="yes">{t("Yes", "हाँ")}</option>
          <option value="no">{t("No", "नहीं")}</option>
        </SelectField>
        <SelectField label={t("Bought around", "लगभग कब ख़रीदा")} {...field("year")}>
          <Placeholder />
          {years.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </SelectField>
      </div>
      <p className="text-sm leading-5 text-muted-foreground">
        {t(
          "A fair price depends on these. Your best guess is fine, and we remember them for next time.",
          "सही कीमत इन पर निर्भर है। अंदाज़ा भी ठीक है, और अगली बार के लिए हम इन्हें याद रखेंगे।",
        )}
      </p>
      {needsConsent && (
        <ConsentBox checked={allowsMedia} onChange={setAllowsMedia}>
          {t(
            "I allow photos and a short video of the AC in this home to be kept for this check. They are deleted 180 days after it ends, or earlier if I ask.",
            "मैं इस घर के AC की फ़ोटो और एक छोटा वीडियो इस चेक के लिए रखने की अनुमति देता/देती हूँ। चेक ख़त्म होने के 180 दिन बाद, या मेरे कहने पर पहले ही, ये हट जाएँगे।",
          )}
        </ConsentBox>
      )}
      <FeeNote homeId={home.id} />
      <FormError error={start.error} />
      <Button type="submit" size="lg" className="mt-1" aria-disabled={isBusy}>
        {isBusy
          ? t("Making the link…", "लिंक बन रहा है…")
          : t("Get the technician's link", "टेक्नीशियन का लिंक लें")}
      </Button>
    </form>
  );
}

function Placeholder() {
  const t = useText();
  return (
    <option value="" disabled>
      {t("Choose", "चुनें")}
    </option>
  );
}
