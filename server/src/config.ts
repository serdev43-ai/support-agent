const env = process.env
const number = (name: string, fallback: number) => {
  const value = Number(env[name] || fallback)
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a number`)
  return value
}
const list = (name: string) => (env[name] ?? '').split(',').map((item) => item.trim()).filter(Boolean)

export const config = {
  databaseUrl: env.DATABASE_URL || 'postgresql://support:support@db:5432/support',
  modelDir: env.EMBEDDINGS_DIR || '/model',
  kbDir: env.KB_DIR || '/kb',
  port: number('PORT', 8000),
  demo: (env.DEMO_MODE || 'true') === 'true',
  publicUrl: (env.PUBLIC_URL || 'http://localhost:8093').replace(/\/$/, ''),
  operatorEmail: env.OPERATOR_EMAIL || 'operator@example.test',
  operatorPassword: env.OPERATOR_PASSWORD || 'demo-password',
  secureCookie: env.SESSION_SECURE_COOKIE === 'true',
  // Sites that may embed the widget. The same site is always allowed.
  widgetOrigins: list('WIDGET_ORIGINS'),
  // Hosts from which an operator may import FAQ pages. Empty means import by link is off.
  importHosts: list('KB_IMPORT_HOSTS'),
  llm: {
    driver: env.LLM_DRIVER || 'mock',
    apiKey: env.ANTHROPIC_API_KEY || '',
    model: env.ANTHROPIC_MODEL || 'claude-opus-5-6',
    // Input and output tokens together. After that every question goes to a person until the next day.
    dailyTokens: number('LLM_DAILY_TOKENS', 2_000_000),
  },
  telegramToken: env.TELEGRAM_BOT_TOKEN || '',
  telegramApi: env.TELEGRAM_API_URL || 'https://api.telegram.org',
}

if (!['mock', 'claude'].includes(config.llm.driver)) throw new Error('LLM_DRIVER must be "mock" or "claude"')
if (config.llm.driver === 'claude' && !config.llm.apiKey) throw new Error('LLM_DRIVER=claude needs ANTHROPIC_API_KEY')
