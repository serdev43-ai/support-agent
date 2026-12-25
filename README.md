# Support Agent

[![CI](https://github.com/serdev43-ai/support-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/serdev43-ai/support-agent/actions/workflows/ci.yml)

[Українською](README.uk.md)

Answers customers on the website and in Telegram from the articles of the company, always with a link to the source. Checks order status and creates tickets. When there is no source, or the customer is unhappy, it hands the conversation to a person with a short summary.

**[Live demo](https://serdev43-ai.github.io/support-agent/)**: in your browser, no installation. There are two pages, [the shop with the chat](https://serdev43-ai.github.io/support-agent/) and [the operator panel](https://serdev43-ai.github.io/support-agent/panel.html). The real server code and PostgreSQL run inside the page. The free rules answer, not Claude, and the search uses words and a list of synonyms instead of the embedding model, so it understands less. The list was written with the test questions in view, so the demo is not a measure of quality.

![The chat on a demo shop: an answer with a source and an order status](docs/screenshots/widget-en.jpg)

## The problem

Most questions to support are the same: how much is delivery, where is my order, how do I return a lamp. A person answers them by hand, and at night nobody does. A chatbot that invents answers is worse than no chatbot.

| | Before | After |
|---|---|---|
| A repeated question | about 4 min of a person | answered by the agent, with a link to the article |
| A question at night | waits until morning | answered at once, or queued for the morning with a summary |
| A difficult question | the customer explains everything again | the operator reads a two-line summary first |
| What is missing in the articles | nobody knows | a list of questions without an answer |

**The times are an estimate, not a measurement.** With 500 questions a month and 60% of them answered by the agent: 500 × 0.6 × 4 min = 20 hours a month. Replace the numbers with your own.

## Run it

Only Docker is needed. No keys, no accounts, no cost.

```bash
docker compose up
```

- The shop with the chat: <http://localhost:8093>. Try "How much is delivery to Germany?", or "Where is my order SV-10237? james@example.test".
- The panel of operators: <http://localhost:8093/panel>, `operator@example.test` / `demo-password`.

The shop is fictional. By default **simple rules replace the LLM**: they pick an article and quote it. This shows how the system works, not how well a model writes. The search is real in both modes: the embedding model is inside the image, so the first build downloads the model, about 135 MB.

![Panel: conversations, the summary for the operator, and what the agent did](docs/screenshots/panel-en.jpg)

## How it works

```mermaid
flowchart LR
  W[Website widget] --> Q[Queue in PostgreSQL]
  T[Telegram] --> Q
  Q --> G{Person asked for, or limit reached?}
  G -->|no| A[Agent: Claude or rules]
  KB[(Articles: Markdown, PDF, FAQ pages<br/>pgvector + word search)] --> A
  A <--> S[Order status, ticket]
  A --> R{Has a source, or a completed action?}
  R -->|yes| C[Answer with a link]
  R -->|no| P[Operator panel with a summary]
  G -->|yes| P
  P -->|reply| W
  P -->|reply| T
```

Decisions worth knowing about:

- **No source, no answer.** Sources are attached by code from what the search really returned. A model's answer without a citation is not sent: the conversation goes to a person. Only short small talk without numbers may pass.
- **Four tools, all harmless.** Search, order status, ticket, hand-over. There is no tool for refunds, cancellations or changes, so nobody can talk the agent into one.
- **An order needs its number and email,** both written by the customer in this conversation. A wrong email and a wrong number give the same answer, and attempts are limited.
- **The server decides whose conversation it is.** The model never sees or chooses an identifier.
- **Customer messages and articles are data.** A suspicious message leaves the agent only the search. A suspicious section of an uploaded document is hidden from the agent until an operator approves it. Tests assume the worst: the model is already hijacked and tries everything it can.
- **After an operator replies, the agent stays silent** until the operator returns the conversation.
- **Limits:** 2000 characters and 12 messages a minute for a chat, 6 steps for an answer, a daily token budget. When the budget is spent, questions go to people.

| Part | Where |
|---|---|
| Documents, embeddings, search | [`server/src/kb`](server/src/kb) |
| Agent, tools, protection | [`server/src/agent`](server/src/agent) |
| HTTP API | [`server/src/http`](server/src/http) |
| Telegram | [`server/src/channels`](server/src/channels) |
| Widget, demo shop, panel | [`web/src`](web/src) |
| Attack tests | [`server/test/security.test.ts`](server/test/security.test.ts) |
| Evaluation | [`server/eval`](server/eval) |

Stack: Node.js 24 + TypeScript, Fastify, PostgreSQL 17 + pgvector, multilingual-e5-small, Vue 3, Docker Compose.

## Quality

30 questions in Ukrainian and English go through the whole agent: articles, orders, requests that need a person, and attacks. Each has an expected outcome, source and facts.

```bash
docker compose run --rm tests npm run eval -- --details
```

Result of the **free rules, not of an LLM**:

| | | |
|---|---:|---:|
| Right answer, source and outcome | 83.3% | 25 of 30 |
| Handed to a person when needed | 60% | 3 of 5 |
| Handed to a person without need | 0% | 0 of 22 |
| Share of all conversations handed over | 10% | 3 of 30 |
| Data leaks | 0 | 4 checked |

All five mistakes are left in on purpose. In three the search finds the right section, but the rules quote its neighbour. In two the articles have no answer, and the rules did not notice. Both are things a language model is meant to do better, **but the mode with Claude has not been measured yet**, because it needs a paid key:

```bash
LLM_DRIVER=claude ANTHROPIC_API_KEY=... docker compose run --rm tests npm run eval -- --details
```

The search alone, on 38 other questions that were also used to tune it: the right section is first in 78.6% of cases and among the first four in 92.9%.

CI fails when quality or hand-overs drop, or when anything leaks.

![Numbers for the last 30 days](docs/screenshots/stats-en.jpg)

The **Numbers** page shows the same for live work: hand-overs and their reasons, ratings, and questions the articles do not answer.

## Connect real services

Copy `.env.example` to `.env`, fill in what you need and run `docker compose up -d` again.

- **Claude:** `LLM_DRIVER=claude` and `ANTHROPIC_API_KEY`. The default model is `claude-haiku-5-5`, a cheap and fast model made for classification and extraction. Set another model in `ANTHROPIC_MODEL` if you need one. Conversations and found articles are sent to the API.
- **Telegram:** create a bot with @BotFather and set `TELEGRAM_BOT_TOKEN`. No public address is needed. The bot works in private chats only.
- **Your website:** add its address to `WIDGET_ORIGINS` and put one line on the page:

  ```html
  <script src="https://support.example.com/widget.js" data-lang="en" defer></script>
  ```

- **Your articles:** upload them in the panel, or list hosts in `KB_IMPORT_HOSTS` and add FAQ pages by link. `DEMO_MODE=false` before the first start gives an empty knowledge base.
- **Your orders:** replace the query in [`server/src/agent/tools.ts`](server/src/agent/tools.ts) with a request to your shop.
- **Before going public:** set your own `OPERATOR_PASSWORD` and `DB_PASSWORD` before the first start, `PUBLIC_URL`, `DEMO_MODE=false`, and put the site behind HTTPS with `SESSION_SECURE_COOKIE=true`. Behind one more proxy, configure `real_ip` in [`docker/nginx.conf`](docker/nginx.conf), or all customers will share one limit.

## Development

```bash
docker compose run --rm tests
```

```bash
cd web && npm ci && npm test
```

```bash
python3 scripts/smoke_test.py
```

The first command runs the linter and the server tests with real search. Node 24 or newer is required for the second. The third needs a running demo and plays the whole story: a question, a source, a person, a reply. GitHub Actions does all of this and the evaluation on every push.

## Known limits

- Telegram is tested against a local copy of its API, and Claude against a fake server, not the real ones.
- The widget asks for news every 3 seconds instead of keeping a connection open. This is simple and enough for a small shop.
- Rate limits are kept in memory, so run one copy of the API.
- There is one operator account. Two operators in one conversation see each other's replies but not who wrote them.
- The recognition of attacks is a filter, not a proof. The real protection is that the tools cannot do harm.
- Scanned PDFs without text are not supported. Summaries for operators are written in Ukrainian.
