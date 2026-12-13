import { pageLanguage } from "@/lib/language";

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const rupeesAndPaise = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const dateFormats = (options: Intl.DateTimeFormatOptions) => {
  // Fixed, so that the server and every browser show the same date.
  const inIndia = { ...options, timeZone: "Asia/Kolkata" };
  return {
    en: new Intl.DateTimeFormat("en-IN", inIndia),
    hi: new Intl.DateTimeFormat("hi-IN", inIndia),
  };
};
const day = dateFormats({ day: "numeric", month: "short", year: "numeric" });

/** For core-api and ai-media-service fields that end in `_inr`. */
export const formatInr = (amount: number) => rupees.format(amount);

/** "₹600 – ₹3,500", or one amount when both ends are the same. */
export const formatInrBand = (min: number, max: number) =>
  min === max ? formatInr(min) : `${formatInr(min)} – ${formatInr(max)}`;

/** For escrow-service fields that end in `_paise`. */
export const formatPaise = (paise: number) =>
  (paise % 100 === 0 ? rupees : rupeesAndPaise).format(paise / 100);

export const formatDate = (iso: string) => day[pageLanguage()].format(new Date(iso));

const dayAndMonth = dateFormats({ day: "2-digit", month: "short" });
const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Asia/Kolkata",
});
const preciseClock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "Asia/Kolkata",
});
/** Indian time, for records that must read the same everywhere. */
export const formatStamp = (iso: string) => ({
  day: dayAndMonth[pageLanguage()].format(new Date(iso)),
  time: clock.format(new Date(iso)),
  preciseTime: preciseClock.format(new Date(iso)),
});

/** 2026-12-02, for the ledger's date column. */
const ledgerDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "Asia/Kolkata",
});
export const formatLedgerDate = (iso: string) => ledgerDay.format(new Date(iso));

/** 2026-12-02, as a date field wants it. */
export const todayInIndia = () => ledgerDay.format(new Date());
