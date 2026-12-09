const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
const rupeesAndPaise = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const day = new Intl.DateTimeFormat("en-IN", {
  day: "numeric",
  month: "short",
  year: "numeric",
  // Fixed, so that the server and every browser show the same date.
  timeZone: "Asia/Kolkata",
});

/** For core-api and ai-media-service fields that end in `_inr`. */
export const formatInr = (amount: number) => rupees.format(amount);

/** "₹600 – ₹3,500", or one amount when both ends are the same. */
export const formatInrBand = (min: number, max: number) =>
  min === max ? formatInr(min) : `${formatInr(min)} – ${formatInr(max)}`;

/** For escrow-service fields that end in `_paise`. */
export const formatPaise = (paise: number) =>
  (paise % 100 === 0 ? rupees : rupeesAndPaise).format(paise / 100);

export const formatDate = (iso: string) => day.format(new Date(iso));

const dayAndMonth = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  timeZone: "Asia/Kolkata",
});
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
  day: dayAndMonth.format(new Date(iso)),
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
