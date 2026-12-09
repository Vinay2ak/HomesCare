import { create } from "zustand";
import { persist } from "zustand/middleware";

interface HomeState {
  /** May belong to an earlier account, so fall back to the first home. */
  selectedId: string | null;
  select: (id: string) => void;
}

/** The home last chosen on the dashboard. */
export const useHomeStore = create<HomeState>()(
  persist((set) => ({ selectedId: null, select: (id) => set({ selectedId: id }) }), {
    name: "homecare.home",
  }),
);
