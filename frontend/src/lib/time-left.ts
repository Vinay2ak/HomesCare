import { useEffect, useState } from "react";
import type { Text } from "@/lib/language";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const daysText = (amount: number): Text => ({ en: amount === 1 ? "day" : "days", hi: "दिन" });
const hoursText = (amount: number): Text => ({ en: amount === 1 ? "hour" : "hours", hi: "घंटे" });

/** The current time, updated every minute. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Days until a moment, or hours on the last day. Null once it has passed. */
export function timeLeft(until: string, now: number) {
  const left = Date.parse(until) - now;
  if (left <= 0) return null;
  const isDays = left > DAY;
  const amount = Math.ceil(left / (isDays ? DAY : HOUR));
  return { amount, unit: isDays ? daysText(amount) : hoursText(amount) };
}
