export type LanguageOption = {
  code: string;
  label: string;
  aliases: string[];
};

export const AUTO_LANGUAGE = "auto";

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: "ZH", label: "中文（简体）", aliases: ["中文", "简体中文", "Chinese", "zh", "zh-cn", "zho", "chi", "cmn", "ZH"] },
  { code: "EN", label: "英语", aliases: ["英文", "English", "en", "eng", "EN"] },
  { code: "JA", label: "日语", aliases: ["日文", "日本語", "Japanese", "ja", "jpn", "JA"] },
  { code: "KO", label: "韩语", aliases: ["韩文", "한국어", "Korean", "ko", "kor", "KO"] },
  { code: "DE", label: "德语", aliases: ["德文", "Deutsch", "German", "de", "deu", "ger", "DE"] },
  { code: "FR", label: "法语", aliases: ["法文", "Français", "French", "fr", "fra", "fre", "FR"] },
  { code: "ES", label: "西班牙语", aliases: ["西语", "Español", "Spanish", "es", "spa", "ES"] },
  { code: "IT", label: "意大利语", aliases: ["Italiano", "Italian", "it", "ita", "IT"] },
  { code: "NL", label: "荷兰语", aliases: ["Dutch", "nl", "nld", "dut", "NL"] },
  { code: "PT", label: "葡萄牙语", aliases: ["葡语", "Português", "Portuguese", "pt", "por", "PT"] },
  { code: "RU", label: "俄语", aliases: ["俄文", "Русский", "Russian", "ru", "rus", "RU"] },
  { code: "AR", label: "阿拉伯语", aliases: ["Arabic", "ar", "ara", "AR"] },
  { code: "TR", label: "土耳其语", aliases: ["Turkish", "tr", "tur", "TR"] },
  { code: "ID", label: "印尼语", aliases: ["Indonesian", "id", "ind", "ID"] },
  { code: "VI", label: "越南语", aliases: ["Vietnamese", "vi", "vie", "VI"] },
  { code: "TH", label: "泰语", aliases: ["Thai", "th", "tha", "TH"] },
  { code: "PL", label: "波兰语", aliases: ["Polish", "pl", "pol", "PL"] },
  { code: "UK", label: "乌克兰语", aliases: ["Ukrainian", "uk", "ukr", "UK"] },
];

export function normalizeLanguageCode(language: string | undefined, fallback = AUTO_LANGUAGE): string {
  const value = (language ?? "").trim();
  if (!value) return fallback;
  if (value.toLowerCase() === AUTO_LANGUAGE) return AUTO_LANGUAGE;

  const option = SUPPORTED_LANGUAGES.find((item) => {
    const normalized = value.toLowerCase();
    return (
      item.code.toLowerCase() === normalized ||
      item.label.toLowerCase() === normalized ||
      item.aliases.some((alias) => alias.toLowerCase() === normalized)
    );
  });
  return option?.code ?? value;
}

export function languageLabel(language: string | undefined): string {
  const code = normalizeLanguageCode(language);
  if (code === AUTO_LANGUAGE) return "检测语言";
  return SUPPORTED_LANGUAGES.find((item) => item.code === code)?.label ?? code;
}
