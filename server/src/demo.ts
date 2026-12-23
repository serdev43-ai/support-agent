import type { Db } from './db.ts'
import { rows } from './db.ts'

/** Fictional orders. Dates are counted from today, so the demo never looks old. */
const ORDERS: [string, string, string, string[], number, number | null, string | null][] = [
  ['SV-10234', 'anna@example.test', 'sent', ['Люстра Lumen 5', 'LED E27 9 Вт × 5'], 3240, 1, '20450000010234'],
  ['SV-10235', 'petro@example.test', 'new', ['Svitlyk Smart E27 × 2'], 1180, 3, null],
  ['SV-10236', 'olena@example.test', 'delivered', ['Настільна лампа Desk Pro'], 1890, -4, '20450000010236'],
  ['SV-10237', 'james@example.test', 'sent', ['Floor lamp Arc', 'LED E27 9 W × 1'], 2760, 5, '59000000010237'],
  ['SV-10238', 'maria@example.test', 'cancelled', ['LED E14 6 Вт × 10'], 790, null, null],
  ['SV-10239', 'kate@example.test', 'new', ['Svitlyk Smart E27 × 4'], 2360, 2, null],
]

export async function seedOrders(db?: Db) {
  for (const [number, email, status, items, total, days, tracking] of ORDERS) {
    await rows(
      `INSERT INTO orders VALUES ($1, $2, $3, $4, $5, current_date + $6::int, $7) ON CONFLICT (number) DO NOTHING`,
      [number, email, status, items, total, days, tracking],
      db,
    )
  }
}
