/**
 * Reviewers write in English, mostly with ready-made sentences. Those are shown to a family in
 * Hindi. What a reviewer typed in their own words stays as it is.
 */
import type { Language } from "@/lib/language";
import { GAS_AGAIN_REASON } from "@/lib/verdicts";

const HI: Record<string, string> = {
  "In line with what this job usually costs.": "इस काम की आम कीमत के बराबर है।",
  "This job usually costs less in this city.": "इस शहर में यह काम आमतौर पर कम में होता है।",
  "The part is priced above its usual market rate.": "पार्ट की कीमत बाज़ार से ज़्यादा है।",
  "This is normally part of the visit fee.": "यह आमतौर पर विज़िट चार्ज में शामिल होता है।",
  "Gas does not get used up. Unless the leak is found, the new gas will escape too.":
    "गैस अपने आप ख़त्म नहीं होती। लीक मिले बिना नई गैस भी निकल जाएगी।",
  [GAS_AGAIN_REASON]: "इस AC में 6 महीने से कम समय पहले गैस भरी गई थी, इसलिए शायद यह लीक कर रहा है।",
  "Without a photo of the gauge, nobody can see whether the gas is low.":
    "गेज की फ़ोटो के बिना कोई नहीं देख सकता कि गैस कम है या नहीं।",
  "The quote does not say what exactly this is for.": "कोटेशन में साफ़ नहीं लिखा कि यह किस लिए है।",
  "The part's brand or size is missing, so its price cannot be compared.":
    "पार्ट का ब्रांड या साइज़ नहीं लिखा, इसलिए कीमत की तुलना नहीं हो सकती।",
  "The prices are in line with what these jobs usually cost.": "कीमतें इन कामों की आम कीमत के बराबर हैं।",
  "One or more items cost more than they usually do.": "एक या ज़्यादा चीज़ों की कीमत आमतौर से ज़्यादा है।",
  "Do not pay for gas until the leak has been found, or the new gas can escape too.":
    "लीक मिलने तक गैस के पैसे न दें, वरना नई गैस भी निकल सकती है।",
  "Wait with the gas refill until you have seen the pressure gauge.": "प्रेशर गेज देखने तक गैस न भरवाएँ।",
  "What was sent is not enough to judge the price.": "जो भेजा गया है, वह कीमत जाँचने के लिए काफ़ी नहीं है।",
  "Can you bring the price into the fair range?": "क्या आप कीमत सही दायरे में ला सकते हैं?",
  "Which brand and size is the part, and can we see its bill?":
    "पार्ट किस ब्रांड और साइज़ का है, और क्या उसका बिल दिखा सकते हैं?",
  "Where is the leak, and can you show the leak test?": "लीक कहाँ है, और क्या आप लीक टेस्ट दिखा सकते हैं?",
  "What will the leak repair cost, including the gas?": "गैस मिलाकर लीक ठीक करने का कितना लगेगा?",
  "Can you send a photo of the gauge while the AC is running?":
    "क्या आप चलते AC में गेज की फ़ोटो भेज सकते हैं?",
  "What exactly is this item for, and which part will you use?":
    "यह चीज़ किस लिए है, और आप कौन सा पार्ट लगाएँगे?",
  "This is a little more, but not unusual.": "यह थोड़ा ज़्यादा है, पर असामान्य नहीं।",
};

/** Sentences with a place and an amount, as the price book writes them. */
const PATTERNS: [RegExp, string][] = [
  [
    /The one price we have for this job in (.+?) is (₹.+?)\.(?=\s|$)/g,
    "$1 में इस काम की हमारे पास एक ही कीमत है: $2।",
  ],
  [
    /The few prices we have for this job in (.+?) are around (₹.+?)\.(?=\s|$)/g,
    "$1 में इस काम की जो थोड़ी कीमतें हमारे पास हैं, वे लगभग $2 हैं।",
  ],
  [/In ([^.]+?), this job mostly costs (₹.+?)\.(?=\s|$)/g, "$1 में यह काम ज़्यादातर $2 में होता है।"],
];

export function reviewerText(text: string, language: Language): string {
  if (language === "en") return text;
  const known = Object.entries(HI).reduce((all, [en, hi]) => all.replaceAll(en, hi), text);
  return PATTERNS.reduce((all, [pattern, hi]) => all.replace(pattern, hi), known);
}
