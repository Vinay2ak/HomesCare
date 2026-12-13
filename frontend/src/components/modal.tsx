"use client";

import { X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useState } from "react";
import { Drawer } from "vaul";
import { useText } from "@/lib/use-language";
import { useReturnFocus } from "@/lib/use-return-focus";

interface ModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  /** Mounted only while open, so forms start fresh each time. */
  children: React.ReactNode;
}

const overlay = "fixed inset-0 z-40 bg-foreground/40";
const closeButton =
  "-mt-1 -mr-2 rounded-md p-2 text-muted-foreground transition-colors hover:text-foreground";

/** A drawer to drag on phones, a dialog on larger screens. */
export function Modal({ open, onOpenChange, title, description, children }: ModalProps) {
  const t = useText();
  // Chosen once: switching when a phone is turned would discard a half-filled form.
  const [isDesktop] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  const returnFocus = useReturnFocus();
  // Radix warns about a missing description unless told there is none.
  const described = description ? {} : { "aria-describedby": undefined };

  if (isDesktop) {
    return (
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
        <Dialog.Portal>
          <Dialog.Overlay
            className={`${overlay} data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0`}
          />
          <Dialog.Content
            {...described}
            {...returnFocus}
            className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-4rem)] w-full max-w-lg -translate-1/2 flex-col rounded-2xl border bg-card outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-98 data-closed:animate-out data-closed:fade-out-0"
          >
            <div className="flex items-start justify-between gap-4 px-7 pt-7">
              <div>
                <Dialog.Title className="text-xl">{title}</Dialog.Title>
                {description && (
                  <Dialog.Description className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
                    {description}
                  </Dialog.Description>
                )}
              </div>
              <Dialog.Close aria-label={t("Close", "बंद करें")} className={closeButton}>
                <X className="size-5" />
              </Dialog.Close>
            </div>
            <div className="overflow-y-auto px-7 pt-6 pb-7">{children}</div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  return (
    <Drawer.Root open={open} onOpenChange={onOpenChange}>
      <Drawer.Portal>
        <Drawer.Overlay className={overlay} />
        <Drawer.Content
          {...described}
          className="fixed inset-x-0 bottom-0 z-50 mx-auto flex max-h-[92dvh] max-w-xl flex-col rounded-t-2xl border-t bg-card outline-none"
        >
          <Drawer.Handle className="mt-3 mb-1 shrink-0" />
          <div className="flex items-start justify-between gap-4 px-5 pt-4">
            <div>
              <Drawer.Title className="text-xl">{title}</Drawer.Title>
              {description && (
                <Drawer.Description className="mt-1.5 text-[15px] leading-6 text-muted-foreground">
                  {description}
                </Drawer.Description>
              )}
            </div>
            <Drawer.Close aria-label={t("Close", "बंद करें")} className={closeButton}>
              <X className="size-5" />
            </Drawer.Close>
          </div>
          <div className="overflow-y-auto px-5 pt-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
            {children}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
