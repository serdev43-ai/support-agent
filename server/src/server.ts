import { createBrain, startWorkers } from './agent/engine.ts'
import { startTelegram } from './channels/telegram.ts'
import { config } from './config.ts'
import { pool } from './db.ts'
import { buildApp } from './http/app.ts'
import { embed } from './kb/embed.ts'

const brain = createBrain()
// The model is loaded before the first question, not during it.
await embed('query', 'warm up')
const app = await buildApp(brain, { logger: true })
const stopWorkers = startWorkers(brain)
const stopTelegram = config.telegramToken ? startTelegram(brain) : async () => {}
await app.listen({ host: '0.0.0.0', port: config.port })
console.log(`Support agent is ready. Model: ${brain.model}. Telegram: ${config.telegramToken ? 'on' : 'off'}`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    // Unfinished answers stay in the queue and continue after the start.
    setTimeout(() => process.exit(0), 8000).unref()
    await Promise.all([app.close(), stopWorkers(), stopTelegram()])
    await pool.end()
  })
}
