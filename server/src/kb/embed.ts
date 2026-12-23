import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Tokenizer } from '@huggingface/tokenizers'
import { InferenceSession, Tensor } from 'onnxruntime-node'
import { config } from '../config.ts'

// multilingual-e5-small: 384 numbers per text, about 100 languages, works on a plain CPU without a key.
const MAX_TOKENS = 512

async function load() {
  const json = async (name: string) => JSON.parse(await readFile(join(config.modelDir, name), 'utf8'))
  const [tokenizer, settings, session] = await Promise.all([
    json('tokenizer.json'),
    json('tokenizer_config.json'),
    InferenceSession.create(join(config.modelDir, 'onnx/model_quantized.onnx'), { intraOpNumThreads: 2, logSeverityLevel: 3 }),
  ])
  return { tokenizer: new Tokenizer(tokenizer, settings), session }
}

let model: ReturnType<typeof load> | undefined

/** The model was trained with these prefixes. Without them the search is noticeably worse. */
export async function embed(kind: 'query' | 'passage', text: string): Promise<number[]> {
  const { tokenizer, session } = await (model ??= load())
  let { ids } = tokenizer.encode(`${kind}: ${text}`)
  if (ids.length > MAX_TOKENS) ids = [...ids.slice(0, MAX_TOKENS - 1), ids.at(-1)!]
  const tensor = (value: (id: number) => number) =>
    new Tensor('int64', BigInt64Array.from(ids, (id) => BigInt(value(id))), [1, ids.length])
  const input: Record<string, Tensor> = { input_ids: tensor((id) => id), attention_mask: tensor(() => 1) }
  if (session.inputNames.includes('token_type_ids')) input.token_type_ids = tensor(() => 0)
  const output = (await session.run(input))[session.outputNames[0]!]!
  const data = output.data as Float32Array
  const size = output.dims[2]!

  const mean = new Array<number>(size).fill(0)
  for (let token = 0; token < ids.length; token++) for (let i = 0; i < size; i++) mean[i]! += data[token * size + i]!
  const length = Math.hypot(...mean)
  return mean.map((value) => value / length)
}

export const toVector = (values: number[]) => `[${values.join(',')}]`
