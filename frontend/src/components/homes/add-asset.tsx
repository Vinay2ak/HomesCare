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
import { PHOTO_TYPES, uploadPhoto } from "@/lib/upload";
import { cn } from "@/lib/utils";
import type { AssetCategory, HomeDetail } from "@/types/api";

const NEW_ROOM = "new";
const ROOM_IDEAS = [
  "Living Room",
  "Master Bedroom",
  "Kitchen",
  "Bathroom",
  "Balcony",
  "Electrical Panel",
];

interface AddAssetProps {
  home: HomeDetail;
  /** Chosen in advance when the button is inside a room. */
  roomId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddAsset({ home, roomId, open, onOpenChange }: AddAssetProps) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Add an appliance">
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
      toast.success("Appliance added");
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
          aria-label="Photo of the appliance sticker"
        />
        <Button
          type="button"
          variant="outline"
          className="w-full"
          aria-disabled={scan.isPending}
          onClick={() => !scan.isPending && fileInput.current?.click()}
        >
          <ScanText />
          {scan.isPending ? "Reading the sticker…" : "Scan Appliance Sticker"}
        </Button>
        <p role="status" className="mt-2.5 text-sm leading-5 text-muted-foreground">
          {nothingRead
            ? "No details could be read. Try a closer, sharper photo, or type them in."
            : scan.data?.model_used === "mock"
              ? "Sample details: the AI is in mock mode, so these are not from your photo."
              : scan.data
                ? "Filled in from your photo. Check them against the sticker."
                : "A photo of the sticker fills in the brand, model and serial number."}
        </p>
      </div>

      <SelectField label="Type" {...field("category")}>
        <option value="" disabled>
          Choose one
        </option>
        {Object.entries(CATEGORY).map(([value, { label }]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </SelectField>

      <TextField
        label="Brand"
        optional
        maxLength={80}
        className={reading}
        disabled={scan.isPending}
        {...field("brand")}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Model"
          optional
          figure
          maxLength={80}
          className={reading}
          disabled={scan.isPending}
          {...field("model_number")}
        />
        <TextField
          label="Serial number"
          optional
          figure
          maxLength={80}
          className={reading}
          disabled={scan.isPending}
          {...field("serial_number")}
        />
      </div>

      <SelectField label="Room" {...field("room")}>
        {home.rooms.map((room) => (
          <option key={room.id} value={room.id}>
            {room.name}
          </option>
        ))}
        <option value={NEW_ROOM}>Add a new room</option>
      </SelectField>
      {form.room === NEW_ROOM && (
        <>
          <TextField
            label="Room name"
            list="room-ideas"
            placeholder="Master Bedroom"
            maxLength={80}
            {...field("newRoom")}
          />
          <datalist id="room-ideas">
            {ROOM_IDEAS.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
        </>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Bought on" optional type="date" {...field("purchase_date")} />
        <TextField
          label="Maker's warranty ends"
          optional
          type="date"
          {...field("warranty_expiry")}
        />
      </div>

      <FormError error={save.error} />
      <Button type="submit" size="lg" className="mt-2" aria-disabled={save.isPending}>
        {save.isPending ? "Adding appliance…" : "Add appliance"}
      </Button>
    </form>
  );
}
