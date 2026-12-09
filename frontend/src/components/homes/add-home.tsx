"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { FormError, TextField } from "@/components/form";
import { Modal } from "@/components/modal";
import { Button } from "@/components/ui/button";
import { core } from "@/lib/api-client";
import type { Home } from "@/types/api";

interface AddHomeProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdded: (home: Home) => void;
}

export function AddHome({ open, onOpenChange, onAdded }: AddHomeProps) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Add a home"
      description="The address is for you and the technicians you hire. It never appears on a shared passport."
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
        label="What do you call it?"
        placeholder="Whitefield Flat"
        maxLength={80}
        {...field("nickname")}
      />
      <div className="grid grid-cols-[2fr_3fr] gap-4">
        <TextField label="Flat" optional maxLength={40} {...field("flat_number")} />
        <TextField label="Society" optional maxLength={120} {...field("society_name")} />
      </div>
      <TextField label="Street and area" maxLength={300} {...field("address_line")} />
      <TextField label="City" maxLength={80} {...field("city")} />
      <FormError error={add.error} />
      <Button type="submit" size="lg" className="mt-2" aria-disabled={add.isPending}>
        {add.isPending ? "Adding home…" : "Add home"}
      </Button>
    </form>
  );
}
