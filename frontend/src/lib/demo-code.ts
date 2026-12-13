/**
 * The second login step for the demo reviewer and admin, so that their buttons work without a
 * phone. Only a development backend with seeded accounts has this secret (seed_demo.py).
 */
const DEMO_SECRET = "HOMECAREDEMOONLYHOMECAREDEMOONLY";
const STEP_SECONDS = 30;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** The codes that are valid now. One that was used before is refused, so there are three. */
export async function demoCodes(): Promise<string[]> {
  const bits = [...DEMO_SECRET]
    .map((letter) => ALPHABET.indexOf(letter).toString(2).padStart(5, "0"))
    .join("");
  const secret = Uint8Array.from({ length: bits.length / 8 }, (_, byte) =>
    parseInt(bits.slice(byte * 8, byte * 8 + 8), 2),
  );
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-1" }, false, [
    "sign",
  ]);
  const now = Math.floor(Date.now() / 1000 / STEP_SECONDS);
  return Promise.all(
    [now - 1, now, now + 1].map(async (step) => {
      const message = new DataView(new ArrayBuffer(8));
      message.setUint32(4, step);
      const digest = new DataView(await crypto.subtle.sign("HMAC", key, message));
      const number = digest.getUint32(digest.getUint8(19) & 15) & 0x7fffffff;
      return String(number % 1_000_000).padStart(6, "0");
    }),
  );
}
