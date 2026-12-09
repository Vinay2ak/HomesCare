export const COUNTRIES = [
  { code: "+91", name: "India" },
  { code: "+971", name: "UAE" },
  { code: "+1", name: "US, Canada" },
  { code: "+44", name: "UK" },
  { code: "+65", name: "Singapore" },
  { code: "+61", name: "Australia" },
] as const;

/** E.164, or null if the number cannot be complete. */
export function toE164(countryCode: string, input: string): string | null {
  const typed = input.trim();
  let digits = typed.replace(/\D/g, "");
  if (typed.startsWith("+")) return check(`+${digits}`);
  if (countryCode === "+91") {
    // People often write Indian mobile numbers with a leading 0.
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    if (digits.length !== 10) return null;
  }
  return check(countryCode + digits);
}

// The backend applies the same rule.
const check = (phone: string) => (/^\+[1-9]\d{9,14}$/.test(phone) ? phone : null);

/** +919876543210 becomes "+91 98765 43210". Other countries keep their digits together. */
export function formatPhone(phone: string): string {
  const indian = /^\+91(\d{5})(\d{5})$/.exec(phone);
  if (indian) return `+91 ${indian[1]} ${indian[2]}`;
  const country = COUNTRIES.find(({ code }) => phone.startsWith(code));
  return country ? `${country.code} ${phone.slice(country.code.length)}` : phone;
}
