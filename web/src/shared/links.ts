/** The site can live in a folder: the demo on GitHub Pages does. */
export const HOME = import.meta.env.BASE_URL
export const helpPage = (slug: string) => `${HOME}help/${slug}`
