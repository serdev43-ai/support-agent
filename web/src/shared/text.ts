import type { Source } from './types'

export type Part = { text: string } | { mark: number; source: Source }

/** Divides "140 UAH [1]." into text and marks. A mark without a source stays plain text. */
export function parts(text: string, sources: Source[]): Part[] {
  return text
    .split(/( ?\[\d+\])/)
    .filter(Boolean)
    .map((piece) => {
      const mark = Number(/^ ?\[(\d+)\]$/.exec(piece)?.[1])
      const source = sources[mark - 1]
      return source ? { mark, source } : { text: piece }
    })
}

/** Sources come from our server, but an address is still checked before it becomes a link. */
export const safeUrl = (url: string) => (/^https?:\/\//.test(url) ? url : undefined)
