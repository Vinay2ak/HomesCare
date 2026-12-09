import { useRef } from "react";

/**
 * Props for a dialog's content that is opened from code. Radix only gives the
 * focus back to its own trigger, so without this the keyboard loses its place.
 */
export function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement as HTMLElement | null;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      opener.current?.focus({ preventScroll: true });
    },
  };
}
