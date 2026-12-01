/** The shopper's language from a hook's data: their words in Shintro's answers (blocks, messages). */
export const say = (language: string | undefined, text: { en: string; ar: string }) =>
  language?.startsWith("ar") ? text.ar : text.en;
