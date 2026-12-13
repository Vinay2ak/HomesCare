import type { Language } from "@/lib/language";

/**
 * The date of this notice. The backend keeps the same date in
 * `core-api/app/services/consents.py`: change both together, and everyone is asked again.
 */
export const NOTICE_VERSION = "2026-12-13";

export const agreedText = (language: Language) => ({ notice_version: NOTICE_VERSION, language });

export interface PrivacyText {
  title: string;
  intro: string;
  /** The notice in short, shown before someone agrees. */
  short: string[];
  sections: { title: string; points: string[] }[];
  grievanceTitle: string;
  grievanceText: string;
  noOfficer: string;
  fees: string;
}

const en: PrivacyText = {
  title: "Your privacy",
  intro: "What HomeCare keeps about you, why, for how long, and how you can take it back.",
  short: [
    "We keep your mobile number, your name, your home's address and your repair records, to run the service.",
    "Only you, the people working on your repair or quote, and HomeCare's staff for it can see them. We never sell them.",
    "You can download a copy, or delete everything, from your Account page at any time.",
    "Photos and videos from a quote check are deleted 180 days after the check ends.",
  ],
  sections: [
    {
      title: "What we keep",
      points: [
        "Your mobile number, your name if you give it, and the address of your home.",
        "Your appliances, repairs, warranties, quotes, and what you paid.",
        "Photos and videos that you, or a technician through your link, add.",
        "The messages we send you, and when you agreed to this notice.",
      ],
    },
    {
      title: "Why we keep it",
      points: [
        "To log you in, keep your home's record, and check whether a quote is fair.",
        "Prices from checked quotes go into our price book without names, numbers or addresses.",
        "We don't use your details for advertising.",
      ],
    },
    {
      title: "Photos and videos of a home",
      points: [
        "We ask for this separately, and you can say no. The rest of HomeCare still works.",
        "The person who lives in the home agrees on the link, before anything is photographed.",
        "Only the family and HomeCare's price reviewers can open them. Location details inside a photo are removed.",
        "You can stop this at any time in Account. We then delete the photos and videos of your quote checks within about an hour.",
      ],
    },
    {
      title: "Who else handles it",
      points: [
        "A technician sees the repair or appliance that their link is for, not your account.",
        "A photo you send for an AI diagnosis is read by Google's Gemini service.",
        "Razorpay takes HomeCare's fee. We never see your card or UPI PIN, and we never hold a technician's money for a Quote Check.",
        "Anyone you give your home's passport link to can see the repairs on it, without your name or number.",
      ],
    },
    {
      title: "Where it is kept",
      points: [
        "Photos and videos are kept in Mumbai. The database and our servers are in Singapore.",
        "Your number, name, address and messages are encrypted before they are saved.",
      ],
    },
    {
      title: "How long",
      points: [
        "Photos and videos of a quote check: 180 days after it ends.",
        "Messages: 180 days.",
        "Your home's record, with the photos that prove each repair: until you delete your account.",
        "After that we keep only amounts and dates for our accounts, without your name, number or address.",
      ],
    },
    {
      title: "Your rights",
      points: [
        "See and download your data, or correct it by writing to us.",
        "Delete your account and your data. This also ends a running plan.",
        "Take back your consent. It is as easy as giving it.",
        "Complain to us first, and then to the Data Protection Board of India.",
      ],
    },
  ],
  grievanceTitle: "Complaints",
  grievanceText:
    "Write to our grievance officer. You get an acknowledgement within 48 hours and a solution within one month.",
  noOfficer: "The officer's name and contact will be shown here before HomeCare opens to everyone.",
  fees: "Quote Check gives an opinion on price based on real quotes; it is not a guarantee. You always see our fee before you pay.",
};

const hi: PrivacyText = {
  title: "आपकी प्राइवेसी",
  intro: "HomeCare आपके बारे में क्या रखता है, क्यों, कब तक, और आप इसे वापस कैसे ले सकते हैं।",
  short: [
    "सेवा चलाने के लिए हम आपका मोबाइल नंबर, नाम, घर का पता और मरम्मत का रिकॉर्ड रखते हैं।",
    "इन्हें सिर्फ़ आप, आपकी मरम्मत या कोटेशन पर काम करने वाले लोग, और उसके लिए HomeCare के कर्मचारी देख सकते हैं। हम इन्हें कभी नहीं बेचते।",
    "आप खाता पेज से कभी भी अपनी कॉपी ले सकते हैं, या सब कुछ हटा सकते हैं।",
    "कोटेशन चेक की फ़ोटो और वीडियो, चेक ख़त्म होने के 180 दिन बाद हट जाते हैं।",
  ],
  sections: [
    {
      title: "हम क्या रखते हैं",
      points: [
        "आपका मोबाइल नंबर, आपका नाम अगर आप दें, और आपके घर का पता।",
        "आपके उपकरण, मरम्मत, वारंटी, कोटेशन, और आपने कितना दिया।",
        "वे फ़ोटो और वीडियो जो आप, या आपके लिंक से कोई टेक्नीशियन, जोड़ता है।",
        "हमारे भेजे मैसेज, और आपने यह नोटिस कब मंज़ूर किया।",
      ],
    },
    {
      title: "हम क्यों रखते हैं",
      points: [
        "आपको लॉगिन कराने, घर का रिकॉर्ड रखने, और कोटेशन सही है या नहीं यह जाँचने के लिए।",
        "जाँचे हुए कोटेशन की कीमतें बिना नाम, नंबर या पते के हमारी कीमतों की सूची में जाती हैं।",
        "हम आपकी जानकारी विज्ञापन के लिए इस्तेमाल नहीं करते।",
      ],
    },
    {
      title: "घर की फ़ोटो और वीडियो",
      points: [
        "इसके लिए हम अलग से पूछते हैं, और आप मना कर सकते हैं। बाकी HomeCare फिर भी चलेगा।",
        "कोई भी फ़ोटो लेने से पहले, घर में रहने वाला व्यक्ति लिंक पर मंज़ूरी देता है।",
        "इन्हें सिर्फ़ परिवार और HomeCare के जाँचकर्ता खोल सकते हैं। फ़ोटो के अंदर की जगह की जानकारी हटा दी जाती है।",
        "आप इसे खाता पेज पर कभी भी रोक सकते हैं। तब आपके कोटेशन चेक की फ़ोटो और वीडियो लगभग एक घंटे में हट जाते हैं।",
      ],
    },
    {
      title: "और कौन इसे संभालता है",
      points: [
        "टेक्नीशियन को सिर्फ़ वही मरम्मत या उपकरण दिखता है जिसका लिंक उसके पास है, आपका खाता नहीं।",
        "AI जाँच के लिए भेजी गई फ़ोटो Google की Gemini सेवा पढ़ती है।",
        "HomeCare की फ़ीस Razorpay लेता है। हम आपका कार्ड या UPI PIN कभी नहीं देखते, और कोटेशन चेक में टेक्नीशियन का पैसा कभी नहीं रखते।",
        "जिसे आप घर के पासपोर्ट का लिंक दें, वह उसमें लिखी मरम्मत देख सकता है, आपका नाम या नंबर नहीं।",
      ],
    },
    {
      title: "यह कहाँ रखा जाता है",
      points: [
        "फ़ोटो और वीडियो मुंबई में रखे जाते हैं। डेटाबेस और हमारे सर्वर सिंगापुर में हैं।",
        "आपका नंबर, नाम, पता और मैसेज सेव होने से पहले एन्क्रिप्ट किए जाते हैं।",
      ],
    },
    {
      title: "कब तक",
      points: [
        "कोटेशन चेक की फ़ोटो और वीडियो: चेक ख़त्म होने के 180 दिन बाद तक।",
        "मैसेज: 180 दिन।",
        "घर का रिकॉर्ड और हर मरम्मत के सबूत की फ़ोटो: जब तक आप खाता न हटाएँ।",
        "उसके बाद हम अपने हिसाब के लिए सिर्फ़ रकम और तारीख़ रखते हैं, बिना आपके नाम, नंबर या पते के।",
      ],
    },
    {
      title: "आपके अधिकार",
      points: [
        "अपनी जानकारी देखना और डाउनलोड करना, या हमें लिखकर उसे ठीक कराना।",
        "अपना खाता और जानकारी हटाना। इससे चालू प्लान भी ख़त्म हो जाता है।",
        "अपनी मंज़ूरी वापस लेना। यह मंज़ूरी देने जितना ही आसान है।",
        "पहले हमसे शिकायत करना, और फिर भारत के डेटा प्रोटेक्शन बोर्ड से।",
      ],
    },
  ],
  grievanceTitle: "शिकायत",
  grievanceText:
    "हमारे शिकायत अधिकारी को लिखें। 48 घंटे में जवाब मिलेगा कि शिकायत मिल गई, और एक महीने में हल।",
  noOfficer: "HomeCare सबके लिए खुलने से पहले अधिकारी का नाम और संपर्क यहाँ दिखेगा।",
  fees: "कोटेशन चेक असली कोटेशन के आधार पर कीमत के बारे में एक राय देता है; यह गारंटी नहीं है। पैसे देने से पहले आपको हमारी फ़ीस हमेशा दिखती है।",
};

export const PRIVACY_TEXT: Record<Language, PrivacyText> = { en, hi };
