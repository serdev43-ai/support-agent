CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS documents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  lang text NOT NULL,
  kind text NOT NULL,
  -- Set for imported pages: the answer then links to the original.
  url text,
  hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chunks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id bigint NOT NULL REFERENCES documents ON DELETE CASCADE,
  position int NOT NULL,
  heading text NOT NULL,
  anchor text NOT NULL,
  content text NOT NULL,
  embedding vector(384) NOT NULL,
  terms tsvector NOT NULL,
  -- Looks like an instruction for the model. Hidden from the agent until a person approves it.
  quarantined boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS chunks_embedding ON chunks USING hnsw (embedding vector_cosine_ops);
CREATE INDEX IF NOT EXISTS chunks_terms ON chunks USING gin (terms);
CREATE INDEX IF NOT EXISTS chunks_document ON chunks (document_id, position);

CREATE TABLE IF NOT EXISTS conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel text NOT NULL CHECK (channel IN ('web', 'telegram')),
  -- Web: hash of the secret kept by the browser. Telegram: chat id.
  external_id text NOT NULL,
  customer text NOT NULL DEFAULT '',
  lang text NOT NULL DEFAULT 'uk',
  status text NOT NULL DEFAULT 'bot' CHECK (status IN ('bot', 'waiting', 'operator', 'closed')),
  escalation_reason text,
  summary text,
  escalated_at timestamptz,
  -- Queue of the agent: a customer message that has no answer yet.
  needs_reply boolean NOT NULL DEFAULT false,
  -- Customer messages up to this one are answered. A message can arrive while the agent is writing.
  answered_id bigint NOT NULL DEFAULT 0,
  attempts int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, external_id)
);
CREATE INDEX IF NOT EXISTS conversations_queue ON conversations (updated_at) WHERE needs_reply;

-- Every hand-over to a person. The conversation itself keeps only the latest one.
CREATE TABLE IF NOT EXISTS escalations (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  reason text NOT NULL,
  -- The last words of the customer before it.
  question text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS escalations_created ON escalations (created_at);

CREATE TABLE IF NOT EXISTS messages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('customer', 'agent', 'operator', 'notice')),
  text text NOT NULL,
  -- [{title, url, quote}]
  sources jsonb NOT NULL DEFAULT '[]',
  -- For the operator only: suspicious input, answer without a source.
  flags text[] NOT NULL DEFAULT '{}',
  rating smallint CHECK (rating IN (-1, 1)),
  -- Telegram only: false until the message is sent to the customer.
  delivered boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_conversation ON messages (conversation_id, id);
CREATE INDEX IF NOT EXISTS messages_undelivered ON messages (id) WHERE NOT delivered;

CREATE TABLE IF NOT EXISTS orders (
  number text PRIMARY KEY,
  email text NOT NULL,
  status text NOT NULL,
  items text[] NOT NULL,
  total numeric(10, 2) NOT NULL,
  delivery_date date,
  tracking text
);

CREATE TABLE IF NOT EXISTS tickets (
  id bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  subject text NOT NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- One row per answer of the agent: cost, speed and result.
CREATE TABLE IF NOT EXISTS runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  model text NOT NULL,
  outcome text NOT NULL,
  input_tokens int NOT NULL DEFAULT 0,
  output_tokens int NOT NULL DEFAULT 0,
  duration_ms int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Audit of everything the agent did.
CREATE TABLE IF NOT EXISTS tool_calls (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  conversation_id uuid NOT NULL REFERENCES conversations ON DELETE CASCADE,
  name text NOT NULL,
  input jsonb NOT NULL,
  result text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tool_calls_conversation ON tool_calls (conversation_id, id);

CREATE TABLE IF NOT EXISTS operators (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  operator_id bigint NOT NULL REFERENCES operators ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
