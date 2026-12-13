import type { Language } from "@/lib/language";
import type { QuoteAppliance, QuoteItem, QuoteLine } from "@/types/api";

/** What a quote can charge for, in the order a technician would say it. */
export const QUOTE_ITEMS: Record<Language, Record<QuoteItem, string>> = {
  en: {
    visit_fee: "Visit fee",
    service_dry: "Service, dry",
    service_wet: "Service, wet (with water)",
    gas_refill_R32: "Gas refill, R32",
    gas_refill_R22: "Gas refill, R22",
    leak_fix_brazing: "Leak repair (brazing)",
    capacitor: "Capacitor",
    fan_motor: "Fan motor",
    PCB_repair: "PCB repair",
    compressor: "Compressor",
    other: "Something else",
  },
  hi: {
    visit_fee: "विज़िट चार्ज",
    service_dry: "सर्विस, सूखी",
    service_wet: "सर्विस, पानी वाली",
    gas_refill_R32: "गैस भरना, R32",
    gas_refill_R22: "गैस भरना, R22",
    leak_fix_brazing: "लीक की मरम्मत (ब्रेज़िंग)",
    capacitor: "कैपेसिटर",
    fan_motor: "फ़ैन मोटर",
    PCB_repair: "PCB की मरम्मत",
    compressor: "कंप्रेसर",
    other: "कुछ और",
  },
};

export const lineName = (
  { item, description }: Pick<QuoteLine, "item" | "description">,
  language: Language = "en",
) => description ?? QUOTE_ITEMS[language][item];

const AC_WORDS = {
  en: { SPLIT: "split AC", WINDOW: "window AC", ton: "ton", plain: "AC" },
  hi: { SPLIT: "स्प्लिट AC", WINDOW: "विंडो AC", ton: "टन", plain: "AC" },
};

/** "Voltas 1.5 ton split AC" */
export function acName(ac: QuoteAppliance, language: Language = "en"): string {
  const words = AC_WORDS[language];
  return [
    ac.brand,
    ac.tonnage && `${ac.tonnage} ${words.ton}`,
    ac.ac_type ? words[ac.ac_type] : words.plain,
  ]
    .filter(Boolean)
    .join(" ");
}
