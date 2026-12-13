"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { FormError, TextField } from "@/components/form";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import { useText } from "@/lib/use-language";
import type { Home } from "@/types/api";

interface AddHomeProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: (home: Home) => void;
}

export function AddHome({ open, onOpenChange, onAdded }: AddHomeProps) {
  const t = useText();
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={t("Add a home", "घर जोड़ें")}
      description={t(
        "The address is for you and the technicians you hire. It never appears on a shared passport.",
        "पता आपके और आपके बुलाए टेक्नीशियन के लिए है। शेयर किए पासपोर्ट पर यह कभी नहीं दिखता।",
      )}
    >
      <AddHomeForm
        onAdded={(home) => {
          onAdded(home);
          onOpenChange(false);
        }}
      />
    </Modal>
  );
}

function AddHomeForm({ onAdded }: { onAdded: (home: Home) => void }) {
  const t = useText();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    nickname: "",
    flat_number: "",
    society_name: "",
    address_line: "",
    city: "",
  });
  const field = (name: keyof typeof form) => ({
    value: form[name],
    onChange: (event: { target: { value: string } }) =>
      setForm({ ...form, [name]: event.target.value }),
  });

  const add = useMutation({
    mutationFn: () =>
      core.post("/homes", {
        body: {
          ...form,
          flat_number: form.flat_number.trim() || null,
          society_name: form.society_name.trim() || null,
        },
      }),
    onSuccess: async (home) => {
      await queryClient.invalidateQueries({ queryKey: ["homes"] });
      onAdded(home);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!add.isPending) add.mutate();
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <TextField
        label={t("What do you call it?", "आप इसे क्या कहते हैं?")}
        placeholder={t("Whitefield Flat", "मम्मी-पापा का घर")}
        maxLength={80}
        {...field("nickname")}
      />
      <div className="grid grid-cols-[2fr_3fr] gap-4">
        <TextField label={t("Flat", "फ़्लैट")} optional maxLength={40} {...field("flat_number")} />
        <TextField
          label={t("Society", "सोसाइटी")}
          optional
          maxLength={120}
          {...field("society_name")}
        />
      </div>
      <TextField
        label={t("Street and area", "गली और इलाका")}
        maxLength={300}
        {...field("address_line")}
      />
      <TextField label={t("City", "शहर")} maxLength={80} {...field("city")} />
      <FormError error={add.error} />
      <Button type="submit" size="lg" className="mt-2" aria-disabled={add.isPending}>
        {add.isPending ? t("Adding home…", "घर जुड़ रहा है…") : t("Add home", "घर जोड़ें")}
      </Button>
    </form>
  );
}
