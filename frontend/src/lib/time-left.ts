import { useEffect, useState } from "react";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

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
  const [amount, unit] =
    left > DAY ? [Math.ceil(left / DAY), "day"] : [Math.ceil(left / HOUR), "hour"];
  return { amount, unit: amount === 1 ? unit : `${unit}s` };
}
