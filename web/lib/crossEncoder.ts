// Scores a question and a passage together, in the visitor's own browser. The model does not fit in the API server's memory.
// The steps are the ones of api/inside/build_ranking.py, which made the saved scores with the same model file.
import { readVocab, tokenize } from "./embed";

const MODEL = "/models/cross-encoder/model.onnx", VOCAB = "/models/minilm/vocab.txt", RUNTIME = "/ort/ort.wasm.min.mjs";
const LIMIT = 512; // tokens the model reads, question and passage together
export const DOWNLOAD_MB = 39; // the model and the program that runs it, before the host compresses them

type Session = { run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array }>> };
type Runtime = {
  env: { wasm: { wasmPaths: string; numThreads: number } };
  InferenceSession: { create: (model: Uint8Array) => Promise<Session> };
  Tensor: new (type: "int64", data: BigInt64Array, dims: number[]) => unknown;
};
type Loaded = { ort: Runtime; session: Session; vocab: Map<string, number> };

async function download(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`The model could not be downloaded (${res.status}).`);
  return res;
}

let loading: Promise<Loaded> | null = null;
async function load(): Promise<Loaded> {
  const [ort, model, vocab] = await Promise.all([
    import(/* turbopackIgnore: true */ /* webpackIgnore: true */ RUNTIME) as Promise<Runtime>,
    download(MODEL).then((r) => r.arrayBuffer()), download(VOCAB).then((r) => r.text())]);
  ort.env.wasm.wasmPaths = "/ort/";
  ort.env.wasm.numThreads = 1;
  return { ort, session: await ort.InferenceSession.create(new Uint8Array(model)), vocab: readVocab(vocab) };
}

/** One list of tokens for both texts. The part number tells the model which text a token belongs to. A long passage is cut, never the question. */
export function pair(question: string, passage: string, vocab: Map<string, number>): { tokens: string[]; parts: number[] } {
  const first = tokenize(question, vocab), second = tokenize(passage, vocab).slice(1, -1).slice(0, LIMIT - first.length - 1);
  return { tokens: [...first, ...second, "[SEP]"], parts: [...first.map(() => 0), ...second.map(() => 1), 1] };
}

export type Scored = { scores: number[]; ms: number; tokens: number };
/** Reads the question with every passage in turn. `onStep` hears how many are done. */
export async function scoreAll(question: string, passages: string[], onStep: (done: number) => void): Promise<Scored> {
  loading ??= load();
  const { ort, session, vocab } = await loading.catch((e) => { loading = null; throw e; });
  const scores: number[] = [];
  let ms = 0, tokens = 0;
  for (const passage of passages) {
    onStep(scores.length);
    await new Promise((r) => setTimeout(r)); // lets the page draw between two passages
    const started = performance.now(), p = pair(question, passage, vocab), n = p.tokens.length;
    const tensor = (v: (i: number) => number) => new ort.Tensor("int64", BigInt64Array.from({ length: n }, (_, i) => BigInt(v(i))), [1, n]);
    const out = await session.run({ input_ids: tensor((i) => vocab.get(p.tokens[i]) ?? 0), token_type_ids: tensor((i) => p.parts[i]) });
    scores.push(Object.values(out)[0].data[0]);
    ms += performance.now() - started;
    tokens += n;
  }
  return { scores, ms, tokens };
}
