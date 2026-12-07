// Languages supported by ElevenLabs (Agents / multilingual TTS + STT). The 32
// languages of Multilingual v2 / Flash v2.5 come first, followed by the extra
// languages Eleven v3 adds. Codes follow ElevenLabs' language codes (ISO 639-1,
// plus "fil" for Filipino). See https://elevenlabs.io/docs/capabilities/text-to-speech#supported-languages
export interface ElevenLabsLanguage {
  code: string;
  label: string;
  flag: string;
}

export const ELEVENLABS_LANGUAGES: ElevenLabsLanguage[] = [
  { code: "en", label: "English", flag: "🇺🇸" },
  { code: "ja", label: "Japanese (日本語)", flag: "🇯🇵" },
  { code: "zh", label: "Chinese (中文)", flag: "🇨🇳" },
  { code: "de", label: "German (Deutsch)", flag: "🇩🇪" },
  { code: "hi", label: "Hindi (हिन्दी)", flag: "🇮🇳" },
  { code: "fr", label: "French (Français)", flag: "🇫🇷" },
  { code: "ko", label: "Korean (한국어)", flag: "🇰🇷" },
  { code: "pt", label: "Portuguese (Português)", flag: "🇵🇹" },
  { code: "it", label: "Italian (Italiano)", flag: "🇮🇹" },
  { code: "es", label: "Spanish (Español)", flag: "🇪🇸" },
  { code: "id", label: "Indonesian (Bahasa Indonesia)", flag: "🇮🇩" },
  { code: "nl", label: "Dutch (Nederlands)", flag: "🇳🇱" },
  { code: "tr", label: "Turkish (Türkçe)", flag: "🇹🇷" },
  { code: "fil", label: "Filipino", flag: "🇵🇭" },
  { code: "pl", label: "Polish (Polski)", flag: "🇵🇱" },
  { code: "sv", label: "Swedish (Svenska)", flag: "🇸🇪" },
  { code: "bg", label: "Bulgarian (Български)", flag: "🇧🇬" },
  { code: "ro", label: "Romanian (Română)", flag: "🇷🇴" },
  { code: "ar", label: "Arabic (العربية)", flag: "🇸🇦" },
  { code: "cs", label: "Czech (Čeština)", flag: "🇨🇿" },
  { code: "el", label: "Greek (Ελληνικά)", flag: "🇬🇷" },
  { code: "fi", label: "Finnish (Suomi)", flag: "🇫🇮" },
  { code: "hr", label: "Croatian (Hrvatski)", flag: "🇭🇷" },
  { code: "ms", label: "Malay (Bahasa Melayu)", flag: "🇲🇾" },
  { code: "sk", label: "Slovak (Slovenčina)", flag: "🇸🇰" },
  { code: "da", label: "Danish (Dansk)", flag: "🇩🇰" },
  { code: "ta", label: "Tamil (தமிழ்)", flag: "🇮🇳" },
  { code: "uk", label: "Ukrainian (Українська)", flag: "🇺🇦" },
  { code: "ru", label: "Russian (Русский)", flag: "🇷🇺" },
  { code: "hu", label: "Hungarian (Magyar)", flag: "🇭🇺" },
  { code: "no", label: "Norwegian (Norsk)", flag: "🇳🇴" },
  { code: "vi", label: "Vietnamese (Tiếng Việt)", flag: "🇻🇳" },
  // Eleven v3 additions
  { code: "af", label: "Afrikaans", flag: "🇿🇦" },
  { code: "hy", label: "Armenian (Հայերեն)", flag: "🇦🇲" },
  { code: "as", label: "Assamese (অসমীয়া)", flag: "🇮🇳" },
  { code: "az", label: "Azerbaijani (Azərbaycanca)", flag: "🇦🇿" },
  { code: "be", label: "Belarusian (Беларуская)", flag: "🇧🇾" },
  { code: "bn", label: "Bangla (বাংলা)", flag: "🇧🇩" },
  { code: "bs", label: "Bosnian (Bosanski)", flag: "🇧🇦" },
  { code: "ca", label: "Catalan (Català)", flag: "🇪🇸" },
  { code: "et", label: "Estonian (Eesti)", flag: "🇪🇪" },
  { code: "gl", label: "Galician (Galego)", flag: "🇪🇸" },
  { code: "ka", label: "Georgian (ქართული)", flag: "🇬🇪" },
  { code: "gu", label: "Gujarati (ગુજરાતી)", flag: "🇮🇳" },
  { code: "ha", label: "Hausa", flag: "🇳🇬" },
  { code: "he", label: "Hebrew (עברית)", flag: "🇮🇱" },
  { code: "is", label: "Icelandic (Íslenska)", flag: "🇮🇸" },
  { code: "ga", label: "Irish (Gaeilge)", flag: "🇮🇪" },
  { code: "jv", label: "Javanese (Basa Jawa)", flag: "🇮🇩" },
  { code: "kn", label: "Kannada (ಕನ್ನಡ)", flag: "🇮🇳" },
  { code: "kk", label: "Kazakh (Қазақша)", flag: "🇰🇿" },
  { code: "ky", label: "Kyrgyz (Кыргызча)", flag: "🇰🇬" },
  { code: "lv", label: "Latvian (Latviešu)", flag: "🇱🇻" },
  { code: "lt", label: "Lithuanian (Lietuvių)", flag: "🇱🇹" },
  { code: "lb", label: "Luxembourgish (Lëtzebuergesch)", flag: "🇱🇺" },
  { code: "mk", label: "Macedonian (Македонски)", flag: "🇲🇰" },
  { code: "ml", label: "Malayalam (മലയാളം)", flag: "🇮🇳" },
  { code: "mr", label: "Marathi (मराठी)", flag: "🇮🇳" },
  { code: "ne", label: "Nepali (नेपाली)", flag: "🇳🇵" },
  { code: "ps", label: "Pashto (پښتو)", flag: "🇦🇫" },
  { code: "fa", label: "Persian (فارسی)", flag: "🇮🇷" },
  { code: "pa", label: "Punjabi (ਪੰਜਾਬੀ)", flag: "🇮🇳" },
  { code: "sr", label: "Serbian (Српски)", flag: "🇷🇸" },
  { code: "sd", label: "Sindhi (سنڌي)", flag: "🇵🇰" },
  { code: "sl", label: "Slovenian (Slovenščina)", flag: "🇸🇮" },
  { code: "so", label: "Somali (Soomaali)", flag: "🇸🇴" },
  { code: "sw", label: "Swahili (Kiswahili)", flag: "🇰🇪" },
  { code: "te", label: "Telugu (తెలుగు)", flag: "🇮🇳" },
  { code: "th", label: "Thai (ไทย)", flag: "🇹🇭" },
  { code: "ur", label: "Urdu (اردو)", flag: "🇵🇰" },
  { code: "cy", label: "Welsh (Cymraeg)", flag: "🇬🇧" },
];

// M10 Language Management: languages ElevenLabs lists only for Eleven v3
// (everything after the "Eleven v3 additions" marker above, starting with
// Afrikaans). Voice support for these depends on the agent's voice model.
const FIRST_V3_ONLY_INDEX = ELEVENLABS_LANGUAGES.findIndex((l) => l.code === "af");

export function elevenLabsVoiceTier(code: string): "multilingual" | "v3-only" | "not-listed" {
  const i = ELEVENLABS_LANGUAGES.findIndex((l) => l.code === code);
  if (i < 0) return "not-listed";
  return FIRST_V3_ONLY_INDEX >= 0 && i >= FIRST_V3_ONLY_INDEX ? "v3-only" : "multilingual";
}
