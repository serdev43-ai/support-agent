/** The folder kb/ as files of the site. */
const FILES = import.meta.glob<string>('../../../../kb/*/*', { eager: true, query: '?url', import: 'default' })
const entries = Object.entries(FILES).map(([path, url]) => [path.slice(path.indexOf('/kb/')), url] as const)

export const join = (...parts: string[]) => parts.join('/')

export const readdir = async (folder: string) => entries.filter(([path]) => path.startsWith(`${folder}/`)).map(([path]) => path.slice(folder.length + 1))

export async function readFile(name: string) {
  const response = await fetch(new URL(entries.find(([path]) => path === name)![1], location.href))
  if (!response.ok) throw new Error(`${name}: ${response.status}`)
  return new Uint8Array(await response.arrayBuffer())
}
