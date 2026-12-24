/** As much of Fastify as the routes of the server need: they are registered here and called without a network. */
export type Call = { method: string; url: string; headers: Record<string, string>; body?: unknown; file?: File }
export type Result = { status: number; data?: unknown }

type Request = {
  query: Record<string, string>
  params: Record<string, string>
  headers: Record<string, string>
  cookies: Record<string, string>
  body: unknown
  log: Pick<Console, 'error'>
  file: () => Promise<{ filename: string; toBuffer: () => Promise<Uint8Array> } | undefined>
}
type Handler = (request: Request, reply: Reply) => unknown
type Plugin = ((app: App, options: object) => unknown) & { skip?: boolean }
type Route = { method: string; pattern: RegExp; hooks: Handler[]; handler: Handler }

class Reply {
  status = 200
  data: unknown
  private readonly jar: Map<string, string>

  constructor(jar: Map<string, string>) {
    this.jar = jar
  }
  code(status: number) {
    this.status = status
    return this
  }
  send(data?: unknown) {
    this.data = data
    return this
  }
  setCookie(name: string, value: string) {
    this.jar.set(name, value)
    return this
  }
  clearCookie(name: string) {
    this.jar.delete(name)
    return this
  }
}

export class App {
  private readonly prefix: string
  private readonly routes: Route[]
  private readonly hooks: Handler[] = []
  private readonly jar = new Map<string, string>()
  private onError: (error: Error, request: Request, reply: Reply) => unknown = (error) => {
    throw error
  }

  constructor(prefix = '', routes: Route[] = []) {
    this.prefix = prefix
    this.routes = routes
  }

  async register(plugin: Plugin, { prefix = '' }: { prefix?: string } = {}) {
    if (!plugin.skip) await plugin(new App(this.prefix + prefix, this.routes), {})
  }
  addHook(_name: 'onRequest', hook: Handler) {
    this.hooks.push(hook)
  }
  setErrorHandler(handler: App['onError']) {
    this.onError = handler
  }
  setNotFoundHandler() {}

  private add(method: string, path: string, args: [Handler] | [object, Handler]) {
    const full = (this.prefix + path).replace(/\/$/, '')
    this.routes.push({ method, pattern: new RegExp(`^${full.replace(/:(\w+)/g, '(?<$1>[^/]+)')}/?$`), hooks: this.hooks, handler: args.at(-1) as Handler })
  }
  get(path: string, ...args: [Handler] | [object, Handler]) {
    this.add('GET', path, args)
  }
  post(path: string, ...args: [Handler] | [object, Handler]) {
    this.add('POST', path, args)
  }
  delete(path: string, ...args: [Handler] | [object, Handler]) {
    this.add('DELETE', path, args)
  }

  async call({ method, url, headers, body, file }: Call): Promise<Result> {
    const { pathname, searchParams } = new URL(url, 'http://demo')
    const reply = new Reply(this.jar)
    for (const route of this.routes) {
      const match = route.method === method && route.pattern.exec(pathname)
      if (!match) continue
      const params = Object.fromEntries(Object.entries(match.groups ?? {}).map(([name, value]) => [name, decodeURIComponent(value)]))
      const request: Request = {
        query: Object.fromEntries(searchParams), params, headers, cookies: Object.fromEntries(this.jar), body, log: console,
        file: async () => file && { filename: file.name, toBuffer: async () => new Uint8Array(await file.arrayBuffer()) },
      }
      try {
        for (const hook of route.hooks) await hook(request, reply)
        const data = await route.handler(request, reply)
        if (data !== reply) reply.send(data)
      } catch (error) {
        await this.onError(error as Error, request, reply)
      }
      // The same as sending it over the network: dates become text.
      return { status: reply.status, data: reply.data === undefined ? undefined : JSON.parse(JSON.stringify(reply.data)) }
    }
    return { status: 404, data: { error: 'Not found' } }
  }
}

const Fastify: Plugin & ((options?: object) => App) = Object.assign(() => new App(), { skip: true })
export default Fastify
