import type { AppConfig, TranslationEngine, TranslateResult } from "../../shared/types";
import { translateWithAI } from "./aiTranslator";
import { translateWithDeepLX } from "./deeplxTranslator";
import { translateWithGoogle } from "./googleTranslator";

export async function translateText(
  engine: TranslationEngine,
  text: string,
  targetLanguage: string,
  config: AppConfig,
  sourceLanguage = "auto",
): Promise<TranslateResult> {
  if (!text.trim()) throw new Error("没有可翻译的文本");
  if (text.trim() === "未识别到文字") throw new Error("未识别到文字，无法翻译");

  if (engine === "ai") return translateWithAI(text, targetLanguage, config, sourceLanguage);
  if (engine === "google") return translateWithGoogle(text, targetLanguage, config, sourceLanguage);
  return translateWithDeepLX(text, targetLanguage, config, sourceLanguage);
}
