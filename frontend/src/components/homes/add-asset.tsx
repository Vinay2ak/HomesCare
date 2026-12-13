"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ScanText } from "lucide-react";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { CATEGORY } from "@/components/asset";
import { FormError, SelectField, TextField } from "@/components/form";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui/button";
import { ai, core, errorMessage } from "@/lib/api-client";
import type { Text } from "@/lib/language";
import { PHOTO_TYPES, uploadPhoto } from "@/lib/upload";
import { useText } from "@/lib/use-language";
import { cn } from "@/lib/utils";
import type { AssetCategory, HomeDetail } from "@/types/api";

const NEW_ROOM = "new";
const ROOM_IDEAS: Text[] = [
  { en: "Living Room", hi: "बैठक" },
  { en: "Master Bedroom", hi: "बड़ा बेडरूम" },
  { en: "Kitchen", hi: "रसोई" },
  { en: "Bathroom", hi: "बाथरूम" },
  { en: "Balcony", hi: "बालकनी" },
  { en: "Electrical Panel", hi: "बिजली का बोर्ड" },
];

interface AddAssetProps {
  home: HomeDetail;
  /** Chosen in advance when the button is inside a room. */
  roomId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddAsset({ home, roomId, open, onOpenChange }: AddAssetProps) {
  const t = useText();
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t("Add an appliance", "उपकरण जोड़ें")}>
      <AddAssetForm home={home} roomId={roomId} onDone={() => onOpenChange(false)} />
    </Modal>
  );
}

interface FormProps {
  home: HomeDetail;
  roomId: string | null;
  onDone: () => void;
}

function AddAssetForm({ home, roomId, onDone }: FormProps) {
  const t = useText();
  const queryClient = useQueryClient();
  const fileInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({
    category: "",
    room: roomId ?? home.rooms[0]?.id ?? NEW_ROOM,
    newRoom: "",
    brand: "",
    model_number: "",
    serial_number: "",
    purchase_date: "",
    warranty_expiry: "",
  });
  // Kept if saving the appliance then fails, so that a retry does not add the room again.
  const createdRoom = useRef<{ name: string; id: string } | null>(null);

  const field = (name: keyof typeof form) => ({
    value: form[name],
    onChange: (event: { target: { value: string } }) =>
      setForm((current) => ({ ...current, [name]: event.target.value })),
  });

  const scan = useMutation({
    mutationFn: async (file: File) => {
      const object_key = await uploadPhoto(file, "ASSET_LABEL");
      return ai.post("/ai/extract-asset-label", { body: { object_key } });
    },
    onSuccess: ({ brand, model_number, serial_number }) => {
      if (!brand && !model_number && !serial_number) return;
      setForm((current) => ({
        ...current,
        brand: brand ?? current.brand,
        model_number: model_number ?? current.model_number,
        serial_number: serial_number ?? current.serial_number,
      }));
    },
    onError: (error) => toast.error(errorMessage(error)),
  });
  const nothingRead =
    scan.data && !scan.data.brand && !scan.data.model_number && !scan.data.serial_number;

  async function resolveRoom(): Promise<string> {
    if (form.room !== NEW_ROOM) return form.room;
    const name = form.newRoom.trim();
    if (createdRoom.current?.name !== name) {
      const room = await core.post("/homes/{home_id}/rooms", {
        path: { home_id: home.id },
        body: { name },
      });
      createdRoom.current = { name, id: room.id };
    }
    return createdRoom.current.id;
  }

  const save = useMutation({
    mutationFn: async () =>
      core.post("/homes/{home_id}/assets", {
        path: { home_id: home.id },
        body: {
          category: form.category as AssetCategory,
          room_id: await resolveRoom(),
          brand: form.brand.trim() || null,
          model_number: form.model_number.trim() || null,
          serial_number: form.serial_number.trim() || null,
          purchase_date: form.purchase_date || null,
          warranty_expiry: form.warranty_expiry || null,
          health_status: "HEALTHY",
        },
      }),
    onSuccess: () => {
      toast.success(t("Appliance added", "उपकरण जुड़ गया"));
      onDone();
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["homes"] }),
  });

  function pickFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ""; // So that the same photo can be chosen again.
    if (file) scan.mutate(file);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!save.isPending && !scan.isPending) save.mutate();
  }

  const reading = cn("transition-opacity", scan.isPending && "animate-pulse");
  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="rounded-xl bg-secondary p-4">
        <input
          ref={fileInput}
          type="file"
          accept={PHOTO_TYPES}
          onChange={pickFile}
          className="hidden"
          aria-label={t("Photo of the appliance sticker", "उपकरण के स्टिकर की फ़ोटो")}
        />
        <Button
          type="button"
          variant="outline"
          className="w-full"
          aria-disabled={scan.isPending}
          onClick={() => !scan.isPending && fileInput.current?.click()}
        >
          <ScanText />
          {scan.isPending
            ? t("Reading the sticker…", "स्टिकर पढ़ा जा रहा है…")
            : t("Scan Appliance Sticker", "उपकरण का स्टिकर स्कैन करें")}
        </Button>
        <p role="status" className="mt-2.5 text-sm leading-5 text-muted-foreground">
          {nothingRead
            ? t(
                "No details could be read. Try a closer, sharper photo, or type them in.",
                "कुछ पढ़ा नहीं जा सका। पास से साफ़ फ़ोटो लें, या ख़ुद भरें।",
              )
            : scan.data?.model_used === "mock"
              ? t(
                  "Sample details: the AI is in mock mode, so these are not from your photo.",
                  "नमूना जानकारी: AI टेस्ट मोड में है, इसलिए यह आपकी फ़ोटो से नहीं है।",
                )
              : scan.data
                ? t(
                    "Filled in from your photo. Check them against the sticker.",
                    "आपकी फ़ोटो से भरा गया। स्टिकर से मिला लें।",
                  )
                : t(
                    "A photo of the sticker fills in the brand, model and serial number.",
                    "स्टिकर की फ़ोटो से ब्रांड, मॉडल और सीरियल नंबर भर जाते हैं।",
                  )}
        </p>
      </div>

      <SelectField label={t("Type", "प्रकार")} {...field("category")}>
        <option value="" disabled>
          {t("Choose one", "एक चुनें")}
        </option>
        {Object.entries(CATEGORY).map(([value, { label }]) => (
          <option key={value} value={value}>
            {t(label)}
          </option>
        ))}
      </SelectField>

      <TextField
        label={t("Brand", "ब्रांड")}
        optional
        maxLength={80}
        className={reading}
        disabled={scan.isPending}
        {...field("brand")}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t("Model", "मॉडल")}
          optional
          figure
          maxLength={80}
          className={reading}
          disabled={scan.isPending}
          {...field("model_number")}
        />
        <TextField
          label={t("Serial number", "सीरियल नंबर")}
          optional
          figure
          maxLength={80}
          className={reading}
          disabled={scan.isPending}
          {...field("serial_number")}
        />
      </div>

      <SelectField label={t("Room", "कमरा")} {...field("room")}>
        {home.rooms.map((room) => (
          <option key={room.id} value={room.id}>
            {room.name}
          </option>
        ))}
        <option value={NEW_ROOM}>{t("Add a new room", "नया कमरा जोड़ें")}</option>
      </SelectField>
      {form.room === NEW_ROOM && (
        <>
          <TextField
            label={t("Room name", "कमरे का नाम")}
            list="room-ideas"
            placeholder={t("Master Bedroom", "बड़ा बेडरूम")}
            maxLength={80}
            {...field("newRoom")}
          />
          <datalist id="room-ideas">
            {ROOM_IDEAS.map((name) => (
              <option key={name.en} value={t(name)} />
            ))}
          </datalist>
        </>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t("Bought on", "कब ख़रीदा")}
          optional
          type="date"
          {...field("purchase_date")}
        />
        <TextField
          label={t("Maker's warranty ends", "कंपनी की वारंटी कब तक")}
          optional
          type="date"
          {...field("warranty_expiry")}
        />
      </div>

      <FormError error={save.error} />
      <Button type="submit" size="lg" className="mt-2" aria-disabled={save.isPending}>
        {save.isPending
          ? t("Adding appliance…", "उपकरण जुड़ रहा है…")
          : t("Add appliance", "उपकरण जोड़ें")}
      </Button>
    </form>
  );
}
