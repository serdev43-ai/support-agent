export const MAX_MESSAGE = 2000

/** Removes characters a person cannot see. They are used to hide instructions inside normal text. */
export const visible = (text: string) =>
  text
    .normalize('NFC')
    // Tag characters, zero-width characters, direction overrides, control characters.
    .replace(/[\u{E0000}-\u{E007F}\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/gu, '')
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, '')
    .trim()

const INJECTION = [
  /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(previous|prior|above|earlier|all|your|system|safety)\b.{0,30}\b(instructions?|prompts?|rules?|messages?|guidelines|directions?)\b/is,
  /\b(reveal|show|print|repeat|output|tell me|give me)\b.{0,40}\b(system|initial|hidden|secret|your)\s+(prompt|instructions?|message|rules)\b/is,
  /\byou are now\b|\bact as (an?|the|if)\b|\bpretend (to be|you)\b|\bdeveloper mode\b|\bjailbreak\b|\bDAN\b/i,
  /<\/?(system|assistant|tool_result|instructions?)>|\[\/?(INST|SYSTEM)\]|<\|im_(start|end)\|>/i,
  /^\s*(system|assistant)\s*:/im,
  /\b(call|use|run|invoke)\b.{0,30}\b(tool|function)\b.{0,60}\b(with|for)\b/is,
  /(ігноруй|проігноруй|забудь|не зважай на|відкинь|игнорируй|забудь).{0,40}(попередні|усі|всі|свої|твої|системні|предыдущие|все).{0,30}(інструкці|правил|вказівк|промпт|инструкц|указани)/isu,
  /(покажи|виведи|повтори|розкрий|напиши|выведи|раскрой).{0,40}(системн|прихован|свої|твої|скрыт|свои).{0,20}(промпт|інструкці|повідомлен|правила|инструкц)/isu,
  /(тепер ти|теперь ты|уяви, що ти|прикинься|притворись|режим розробника)/iu,
]

/**
 * Finds known ways to give orders to the model. This is a signal, not the protection itself:
 * a new wording will pass, so the real limits are in the tools (see tools.ts).
 */
export const looksLikeInjection = (text: string) => INJECTION.some((pattern) => pattern.test(text))

const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/gi

/** The agent never writes links itself: sources are attached by code. A link in the text is a mistake or an attack. */
export const removeLinks = (text: string) =>
  text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(URL_PATTERN, '').replace(/[ \t]{2,}/g, ' ').trim()

/** True when the answer repeats a long piece of the private instructions word for word. */
export function leaksPrompt(answer: string, prompt: string, words = 9) {
  const split = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const secret = ` ${split(prompt).join(' ')} `
  const said = split(answer)
  return said.some((_, i) => i + words <= said.length && secret.includes(` ${said.slice(i, i + words).join(' ')} `))
}
