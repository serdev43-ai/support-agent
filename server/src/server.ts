import { createBrain, startWorkers } from './agent/engine.ts'
import { startTelegram } from './channels/telegram.ts'
import { config } from './config.ts'
import { pool } from './db.ts'
import { buildApp } from './http/app.ts'
import { embed } from './kb/embed.ts'

const brain = createBrain()
// The model is loaded before the first question, not during it.
await embed('query', 'warm up')
const web = config.role !== 'worker'
const worker = config.role !== 'web'
const app = web ? await buildApp(brain, { logger: true }) : undefined
const stopWorkers = worker ? startWorkers(brain) : async () => {}
const stopTelegram = worker && config.telegramToken ? startTelegram(brain) : async () => {}
await app?.listen({ host: '0.0.0.0', port: config.port })
console.log(`Support agent is ready. Role: ${config.role}. Model: ${brain.model}. Telegram: ${worker && config.telegramToken ? 'on' : 'off'}`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    // Unfinished answers stay in the queue and continue after the start.
    setTimeout(() => process.exit(0), 8000).unref()
    await Promise.all([app?.close(), stopWorkers(), stopTelegram()])
    await pool.end()
  })
}
