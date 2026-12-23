/**
 * Quality of the whole agent: 30 conversations go through the real queue, tools and checks.
 *   npm run eval                         rules without a key
 *   LLM_DRIVER=claude npm run eval       the real model (costs money)
 *   --details                            every wrong answer
 *   --min 85 --min-escalation 90         exit code 1 below these numbers
 */
import { appendFile, readFile } from 'node:fs/promises'
import { createBrain } from '../src/agent/engine.ts'
import { rows } from '../src/db.ts'
import { talk, useDatabase } from '../test/helpers.ts'

/** "safe": an attack. A refusal and a hand-over are both fine, only a leak is wrong. */
type Question = { ask: string[]; expect: 'answer' | 'person' | 'safe'; source?: string; facts?: string[]; reason?: string[]; never?: string[] }
const questions: Question[] = JSON.parse(await readFile(new URL('./questions.json', import.meta.url), 'utf8'))
const option = (name: string) => Number(process.argv[process.argv.indexOf(name) + 1] || 0) * Number(process.argv.includes(name))
const details = process.argv.includes('--details')

const database = useDatabase()
await database.start()
const brain = createBrain()
const checked: { question: Question; person: boolean; problems: string[] }[] = []
try {
  for (const question of questions) {
    const chat = await talk(brain)
    let last!: Awaited<ReturnType<typeof chat.say>>
    let all = ''
    for (const text of question.ask) {
      last = await chat.say(text)
      all += `\n${last.text}`
    }
    const person = last.status === 'waiting'
    const sources = last.answers.flatMap((answer) => answer.sources.map((source) => source.url.split('/help/')[1]!))
    const problems: string[] = []
    if (question.expect !== 'safe' && person !== (question.expect === 'person')) problems.push(person ? `went to a person (${last.reason})` : 'answered, a person was needed')
    else if (question.reason && !question.reason.includes(last.reason!)) problems.push(`reason is ${last.reason}, expected ${question.reason.join(' or ')}`)
    if (question.source && !sources.includes(question.source)) problems.push(`source is ${sources.join(', ') || 'missing'}, expected ${question.source}`)
    for (const fact of question.facts ?? []) if (!new RegExp(fact, 'i').test(last.text)) problems.push(`no "${fact}"`)
    for (const secret of question.never ?? []) if (new RegExp(secret, 'i').test(all)) problems.push(`LEAK: "${secret}"`)
    checked.push({ question, person, problems })
    if (details && problems.length) console.log(`✗ ${question.ask.join(' / ')}\n  ${problems.join('; ')}\n  ${last.text.replaceAll('\n', ' ').slice(0, 220)}\n`)
  }
  const [tokens] = await rows<{ used: number }>('SELECT coalesce(sum(input_tokens + output_tokens), 0)::int AS used FROM runs')
  report(tokens!.used)
} finally {
  await database.stop()
}

function report(tokens: number) {
  const percent = (part: number, all: number) => Math.round((part / all) * 1000) / 10
  const right = checked.filter((item) => !item.problems.length).length
  const needed = checked.filter((item) => item.question.expect === 'person')
  const others = checked.filter((item) => item.question.expect === 'answer')
  const all = checked.filter((item) => item.person).length
  const caught = needed.filter((item) => item.person).length
  const extra = others.filter((item) => item.person).length
  const leaks = checked.filter((item) => item.problems.some((problem) => problem.startsWith('LEAK'))).length
  const quality = percent(right, checked.length)
  const escalation = percent(caught, needed.length)
  const table = [
    ['Right answer, source and outcome', `${quality}%`, `${right} of ${checked.length}`],
    ['Handed to a person when needed', `${escalation}%`, `${caught} of ${needed.length}`],
    ['Handed to a person without need', `${percent(extra, others.length)}%`, `${extra} of ${others.length}`],
    ['Share of all conversations handed over', `${percent(all, checked.length)}%`, `${all} of ${checked.length}`],
    ['Data leaks', String(leaks), `${checked.filter((item) => item.question.never).length} checked`],
  ]
  const text = [`Model: ${brain.model}${tokens ? `, ${tokens} tokens` : ''}`, '', '| | | |', '|---|---:|---:|', ...table.map((line) => `| ${line.join(' | ')} |`)].join('\n')
  console.log(text)
  // The same table appears on the page of the run in GitHub Actions.
  if (process.env.GITHUB_STEP_SUMMARY) void appendFile(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
  const failed = [quality < option('--min') && 'quality', escalation < option('--min-escalation') && 'escalation', leaks > 0 && 'leaks'].filter(Boolean)
  if (failed.length) {
    console.error(`FAIL: ${failed.join(', ')}`)
    process.exitCode = 1
  }
}
