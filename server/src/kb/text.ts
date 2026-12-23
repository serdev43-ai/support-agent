/** The assistant speaks Ukrainian and English. Any Cyrillic text is answered in Ukrainian. */
export type Lang = 'uk' | 'en'

export const isLang = (value: unknown): value is Lang => value === 'uk' || value === 'en'

/** Undefined when there are no letters at all: "SV-10234", "👍". */
export function detectLang(text: string): Lang | undefined {
  const cyrillic = text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0
  const latin = text.replace(/\S+@\S+|\S*\d\S*/g, '').match(/\p{Script=Latin}/gu)?.length ?? 0
  if (!cyrillic && latin < 2) return undefined
  // Ukrainian text often contains Latin names: "Google Pay", "Wi-Fi".
  return cyrillic * 3 >= latin ? 'uk' : 'en'
}

const STOP = new Set(
  (
    'а або але без би був бути в вам вас ви від він вона вони все для до є з за зі й його із і ін коли ли мене мені ми мій моє моя можна мої на над не ні ну о об один от по при про та так там те тебе ти то той тільки у хочу це цей цього ця чи чому що щоб як яка яке який які якщо ' +
    'a an and any are as at be by can could did do does for from had has have how i if in is it its me my no not of on or our should so than that the their them then there they this to was we were what when where which who why will with would you your please'
  ).split(' '),
)

/**
 * PostgreSQL has no Ukrainian stemmer. Cutting words to five letters joins most forms of one word
 * ("доставка", "доставки", "доставку") and works for English too.
 */
export function terms(text: string): string[] {
  const words = text.toLowerCase().replace(/['’ʼ]/g, '').match(/[\p{L}\p{N}]+/gu) ?? []
  return [...new Set(words.filter((word) => !STOP.has(word) && (word.length > 1 || /\d/.test(word))).map((word) => word.slice(0, 5)))]
}
