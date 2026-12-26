// Turns a question into a neural vector in the visitor's own browser. The model does not fit in the API server's memory.
// The steps are the ones of api/inside/build_vectors.py, which made the saved vectors with the same model file.

const MODEL = "/models/minilm/model.onnx", VOCAB = "/models/minilm/vocab.txt", RUNTIME = "/ort/ort.wasm.min.mjs";
const LIMIT = 256; // tokens the model reads, with the two markers
export const DOWNLOAD_MB = 38; // the model and the program that runs it, before the host compresses them

type Tensor = { data: Float32Array; dims: readonly number[] };
type Session = { run: (feeds: Record<string, unknown>) => Promise<Record<string, Tensor>> };
type Runtime = {
  env: { wasm: { wasmPaths: string; numThreads: number } };
  InferenceSession: { create: (model: Uint8Array) => Promise<Session> };
  Tensor: new (type: "int64", data: BigInt64Array, dims: number[]) => unknown;
};
type Loaded = { ort: Runtime; session: Session; vocab: Map<string, number> };

const PUNCTUATION = /[\p{P}!-/:-@[-`{-~]/u;
const CHINESE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/u;

/** Words and punctuation marks, in lower case and without accents. */
function words(text: string): string[] {
  const out: string[] = [];
  let word = "";
  const end = () => { if (word) out.push(word); word = ""; };
  for (const c of text.normalize("NFD").toLowerCase().normalize("NFD")) {
    if (/\p{Mn}/u.test(c)) continue;
    if (/\s/u.test(c)) end();
    else if (/[\p{Cc}\p{Cf}\ufffd]/u.test(c)) continue;
    else if (PUNCTUATION.test(c) || CHINESE.test(c)) { end(); out.push(c); }
    else word += c;
  }
  end();
  return out;
}

/** Cuts a text into the model's tokens. A word that is not in its list is cut into pieces that are; "##" marks a piece that continues a word. */
export function tokenize(text: string, vocab: Map<string, number>): string[] {
  const out: string[] = [];
  for (const word of words(text)) {
    const chars = [...word], pieces: string[] = [];
    for (let from = 0; from < chars.length;) {
      let to = chars.length, piece = "";
      for (; to > from; to--) {
        piece = (from ? "##" : "") + chars.slice(from, to).join("");
        if (vocab.has(piece)) break;
      }
      if (to === from || chars.length > 100) { pieces.splice(0, pieces.length, "[UNK]"); break; }
      pieces.push(piece);
      from = to;
    }
    out.push(...pieces);
  }
  return ["[CLS]", ...out, "[SEP]"];
}

export const readVocab = (file: string) => new Map(file.split(/\r?\n/).map((word, i) => [word, i] as const).filter(([word]) => word));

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

export type Embedded = { vector: number[]; tokens: string[]; ms: number };

export async function embed(text: string): Promise<Embedded> {
  loading ??= load();
  const { ort, session, vocab } = await loading.catch((e) => { loading = null; throw e; });
  const started = performance.now();
  const all = tokenize(text, vocab);
  const tokens = all.length <= LIMIT ? all : [...all.slice(0, LIMIT - 1), "[SEP]"];
  const n = tokens.length, tensor = (v: (i: number) => number) => new ort.Tensor("int64", BigInt64Array.from({ length: n }, (_, i) => BigInt(v(i))), [1, n]);
  const out = await session.run({ input_ids: tensor((i) => vocab.get(tokens[i]) ?? 0), attention_mask: tensor(() => 1), token_type_ids: tensor(() => 0) });
  const { data, dims } = Object.values(out)[0], size = dims[2];
  const mean = Array.from({ length: size }, (_, k) => { let sum = 0; for (let t = 0; t < n; t++) sum += data[t * size + k]; return sum / n; });
  const length = Math.hypot(...mean);
  return { vector: mean.map((x) => x / length), tokens, ms: performance.now() - started };
}
