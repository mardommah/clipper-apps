const LANG_LABELS: Record<string, string> = {
  en: "English",
  id: "Indonesia",
  ja: "Japanese",
  ko: "Korean",
  zh: "Chinese",
  es: "Spanish",
  fr: "French",
  de: "German",
  pt: "Portuguese",
  ru: "Russian",
  ar: "Arabic",
  hi: "Hindi",
  th: "Thai",
  vi: "Vietnamese",
  ms: "Malay",
};

export const langLabel = (code: string) => LANG_LABELS[code.split("-")[0]] ?? code;
