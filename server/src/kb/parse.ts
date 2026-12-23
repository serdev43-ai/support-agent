import { parse as parseHtml } from 'node-html-parser'
import { getDocumentProxy } from 'unpdf'

export type Section = { heading: string; blocks: string[] }
export type Parsed = { title: string; sections: Section[] }

/** A file the operator can fix. The message is shown in the panel. */
export class DocumentError extends Error {}

const clean = (text: string) => text.replace(/[ \t\u00a0]+/g, ' ').trim()

const plain = (markdown: string) =>
  markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)/g, '')

function build(lines: { heading: boolean; text: string }[], title = ''): Parsed {
  const sections: Section[] = []
  for (const { heading, text } of lines) {
    if (!text) continue
    if (heading && !title) title = text
    else if (heading) sections.push({ heading: text, blocks: [] })
    else {
      if (!sections.length) sections.push({ heading: title, blocks: [] })
      sections.at(-1)!.blocks.push(text)
    }
  }
  const filled = sections.filter((section) => section.blocks.length)
  if (!filled.length) throw new DocumentError('There is no text in this file')
  return { title: title || filled[0]!.heading || 'Untitled', sections: filled }
}

export function parseMarkdown(source: string): Parsed {
  const lines = source
    .replace(/\r/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^(#{1,6}) +(.*)$/gm, '\n\n$1 $2\n\n')
    .split(/\n{2,}/)
    .map((block) => {
      const heading = /^#{1,6} /.test(block.trim())
      const text = block.split('\n').map((line) => clean(plain(line)).replace(/^[*+] /, '- '))
      return { heading, text: text.filter(Boolean).join('\n').replace(/^#{1,6} /, '') }
    })
  return build(lines)
}

export function parseHtmlPage(source: string): Parsed {
  const root = parseHtml(source)
  for (const node of root.querySelectorAll('script, style, nav, header, footer, aside, form, noscript, template, [hidden]')) node.remove()
  const main = root.querySelector('main, article') ?? root.querySelector('body') ?? root
  const lines = main
    .querySelectorAll('h1, h2, h3, h4, summary, dt, p, li, dd, td')
    // The text of a nested element would otherwise appear twice.
    .filter((node) => !node.querySelector('p, li, dd, td'))
    .map((node) => ({
      heading: /^(H\d|SUMMARY|DT)$/.test(node.tagName),
      text: (node.tagName === 'LI' ? '- ' : '') + clean(node.textContent.replace(/\s+/g, ' ')),
    }))
  const first = lines.find((line) => line.heading)
  const title = clean(root.querySelector('title')?.textContent ?? '')
  return build(lines, first ? '' : title)
}

/** Headings in a PDF are found by the font size: larger than the size of most of the text. */
export async function parsePdf(data: Uint8Array): Promise<Parsed> {
  let pages: { text: string; size: number; gap: boolean }[]
  try {
    const pdf = await getDocumentProxy(data)
    if (pdf.numPages > 200) throw new DocumentError('The file has more than 200 pages')
    pages = []
    for (let number = 1; number <= pdf.numPages; number++) {
      const { items } = await (await pdf.getPage(number)).getTextContent()
      let line = { text: '', size: 0, y: 0 }
      let previous: number | undefined
      const push = () => {
        if (clean(line.text)) {
          const gap = previous !== undefined && Math.abs(previous - line.y) > line.size * 1.9
          pages.push({ text: clean(line.text), size: line.size, gap })
          previous = line.y
        }
        line = { text: '', size: 0, y: 0 }
      }
      for (const item of items) {
        if (!('str' in item)) continue
        if (item.str.trim()) {
          line.text += item.str
          line.size = Math.max(line.size, Math.round(item.height))
          line.y = item.transform[5]
        } else line.text += item.str
        if (item.hasEOL) push()
      }
      push()
    }
  } catch (error) {
    if (error instanceof DocumentError) throw error
    throw new DocumentError('This PDF cannot be read')
  }
  if (!pages.length) throw new DocumentError('There is no text in this PDF. Scans are not supported')

  const sizes = new Map<number, number>()
  for (const { text, size } of pages) sizes.set(size, (sizes.get(size) ?? 0) + text.length)
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0]![0]

  const lines: { heading: boolean; text: string; size: number }[] = []
  for (const { text, size, gap } of pages) {
    const heading = size > body * 1.1
    const last = lines.at(-1)
    // Wrapped lines of one heading or one paragraph go together.
    if (last && last.heading === heading && last.size === size && !gap) last.text += ` ${text}`
    else lines.push({ heading, text, size })
  }
  return build(lines.map((line) => ({ ...line, text: line.heading ? line.text.replace(/^\d+(\.\d+)*[.)]? /, '') : line.text })))
}

export async function parseFile(name: string, data: Uint8Array): Promise<Parsed & { kind: string }> {
  const kind = name.toLowerCase().split('.').pop()
  if (kind === 'pdf') return { kind, ...(await parsePdf(data)) }
  const text = new TextDecoder().decode(data)
  if (kind === 'md' || kind === 'txt') return { kind: 'md', ...parseMarkdown(text) }
  if (kind === 'html' || kind === 'htm') return { kind: 'html', ...parseHtmlPage(text) }
  throw new DocumentError('Only .md, .txt, .html and .pdf files are supported')
}
