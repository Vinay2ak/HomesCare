import { pageLanguage } from "@/lib/language";
/** The server explains errors in English. These are the same ones for a page in Hindi. */

const HI: Record<string, string> = {
  NETWORK_ERROR: "HomeCare से संपर्क नहीं हो रहा। इंटरनेट देखकर फिर कोशिश करें।",
  VALIDATION_ERROR: "कोई जानकारी सही नहीं है। देखकर फिर कोशिश करें।",
  NOT_FOUND: "यह नहीं मिला। हो सकता है कि हट गया हो।",
  RATE_LIMITED: "बहुत बार कोशिश हुई। थोड़ा रुककर फिर करें।",

  OTP_INVALID: "कोड ग़लत है या उसका समय निकल गया।",
  OTP_LIMIT_REACHED: "बहुत बार कोड माँगा गया। थोड़ी देर बाद कोशिश करें।",
  OTP_DELIVERY_NOT_CONFIGURED: "अभी लॉगिन कोड नहीं भेजे जा सकते।",
  CODE_INVALID: "कोड ग़लत है या पहले इस्तेमाल हो चुका है।",
  TWO_STEP_ENDED: "शुरू से फिर लॉगिन करें।",
  SESSION_ENDED: "आपका लॉगिन ख़त्म हो गया। फिर से लॉगिन करें।",
  USER_NOT_FOUND: "यह खाता अब नहीं है।",

  NOTICE_CHANGED: "प्राइवेसी नोटिस बदल गया है। उसे देखने के लिए पेज फिर से खोलें।",
  NOTICE_NOT_ACCEPTED: "पहले प्राइवेसी नोटिस पढ़कर मंज़ूर करें।",
  HOME_MEDIA_NOT_ALLOWED: "पहले घर की फ़ोटो और वीडियो की अनुमति दें।",
  REPAIR_UNDER_WAY: "एक मरम्मत अभी चल रही है। उसे पूरा या रद्द करें, फिर खाता हटाएँ।",

  INVALID_JOB_STATUS: "इस मरम्मत पर अभी यह नहीं हो सकता। पेज फिर से खोलें।",
  INVALID_STATE_TRANSITION: "इस भुगतान पर अभी यह नहीं हो सकता। पेज फिर से खोलें।",
  PROOF_NOT_SUBMITTED: "टेक्नीशियन ने अभी मरम्मत का सबूत नहीं भेजा है।",
  AMOUNT_MISMATCH: "आख़िरी रकम रखी गई रकम से अलग है। रखी गई रकम दें, या विवाद दर्ज करें।",
  AMOUNT_OUT_OF_RANGE: "यह रकम इस मरम्मत से मेल नहीं खाती।",
  ESCROW_RELEASE_FAILED: "मंज़ूरी सेव हो गई, पर भुगतान नहीं हुआ। फिर से मंज़ूर करें।",
  ESCROW_UNAVAILABLE: "भुगतान की जाँच नहीं हो पाई। फिर से कोशिश करें।",
  WORKER_DETAILS_REQUIRED: "टेक्नीशियन का नाम और मोबाइल नंबर भरें।",

  INVALID_QUOTE_STATUS: "यह कोटेशन आगे बढ़ चुका है। पेज फिर से खोलें।",
  PAYMENTS_CLOSED: "HomeCare अभी भुगतान नहीं ले सकता।",
  PAYMENT_CLOSED: "यह भुगतान बंद हो चुका है। फिर से शुरू करें।",
  PAYMENT_PROVIDER_UNAVAILABLE: "भुगतान सेवा जवाब नहीं दे रही। थोड़ी देर बाद कोशिश करें।",
  ALREADY_PAID: "आपका पहले वाला भुगतान अभी मिला है। अब कुछ नहीं देना है।",
  PLAN_ACTIVE: "इस घर का प्लान पहले से चालू है।",
  NO_PLAN: "इस घर के प्लान में कोई चेक नहीं बचा है।",

  AI_LIMIT_REACHED: "इस घंटे की सीमा पूरी हो गई। बाद में कोशिश करें।",
  AI_UNAVAILABLE: "AI सेवा अभी नहीं चल रही। थोड़ी देर बाद कोशिश करें।",
  AI_INVALID_RESPONSE: "AI सही जवाब नहीं दे पाया। ज़्यादा साफ़ फ़ोटो लें।",
  MEDIA_TOO_LARGE: "यह फ़ाइल बहुत बड़ी है।",
  MEDIA_UNREADABLE: "यह फ़ाइल नहीं खुली। फिर से लें।",
  PHOTO_UNREADABLE: "यह फ़ोटो नहीं खुली। दूसरी चुनें।",
  UNSUPPORTED_MEDIA: "यह फ़ाइल यहाँ नहीं चलेगी।",
  UPLOAD_FAILED: "फ़ाइल नहीं गई। इंटरनेट देखकर फिर कोशिश करें।",
  UPLOAD_LIMIT_REACHED: "बहुत ज़्यादा फ़ाइलें हो गईं।",
  STORAGE_UNAVAILABLE: "फ़ाइलें अभी नहीं खुल रहीं। फिर से कोशिश करें।",
};

export function errorText(code: string, english: string): string {
  if (pageLanguage() === "en") return english;
  return HI[code] ?? "कुछ गड़बड़ हुई। फिर से कोशिश करें।";
}
