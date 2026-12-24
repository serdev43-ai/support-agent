import './env.ts'
import { startServer } from './app.ts'
import type { Call, Result } from './stubs/fastify.ts'

export type Request = Call & { id: number }
export type Response = Result & { id: number }

/** A database can be open in one place only. Without SharedWorker a second tab gets a temporary one. */
async function start() {
  const free = await new Promise<boolean>((resolve) => {
    if (!navigator.locks) return resolve(false)
    void navigator.locks.request('support-agent-demo', { ifAvailable: true }, (lock) => {
      resolve(lock !== null)
      return lock && new Promise(() => {})
    })
  })
  try {
    return await startServer(free ? 'idb://support-agent-demo' : undefined)
  } catch (error) {
    // Private mode, no space, or a base left by an older version.
    console.warn('The demo works without saving:', error)
    return startServer()
  }
}
const server = start()

function listen(port: MessagePort | DedicatedWorkerGlobalScope) {
  port.onmessage = async ({ data: { id, ...call } }: MessageEvent<Request>) => {
    const result = await server
      .then((handle) => handle(call))
      .catch((error: Error): Result => ({ status: 500, data: { error: error.message } }))
    port.postMessage({ id, ...result } satisfies Response)
  }
}
if ('SharedWorkerGlobalScope' in globalThis) (globalThis as unknown as SharedWorkerGlobalScope).onconnect = ({ ports }) => listen(ports[0]!)
else listen(globalThis as unknown as DedicatedWorkerGlobalScope)
