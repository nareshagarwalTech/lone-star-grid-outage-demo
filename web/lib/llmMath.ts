// The parts of a language model that are small enough to run in the visitor's browser: GPT-2's tokenizer, attention with
// three-line vectors, choosing a word from its scores, and a next-word model that learns from a few sentences.
// No imports, so a script can run this file on its own.

// ------------------------------------------------------------------ tokens

export type Token = { id: number; text: string };
export type Tokenizer = (text: string) => Token[];

const CUT = /'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu;

/** GPT-2's own rules. `merges` is its file of 50,000 pairs, best first. A token's id follows from its place in that file. */
export function tokenizer(merges: string): Tokenizer {
  const plain: number[] = [];
  for (let b = 0; b < 256; b++) if ((b >= 33 && b <= 126) || (b >= 161 && b <= 172) || b >= 174) plain.push(b);
  const order = [...plain, ...Array.from({ length: 256 }, (_, b) => b).filter((b) => !plain.includes(b))];
  const letter = new Map(order.map((b, i) => [b, String.fromCharCode(i < plain.length ? b : 256 + i - plain.length)]));
  const byte = new Map([...letter].map(([b, c]) => [c, b]));
  const ids = new Map(order.map((b, i) => [letter.get(b)!, i]));
  const rank = new Map<string, number>();
  for (const line of merges.split("\n").slice(1)) {
    if (!line) continue;
    rank.set(line, rank.size);
    ids.set(line.replace(" ", ""), 255 + rank.size);
  }
  return (text) => (text.match(CUT) ?? []).flatMap((word) => {
    const parts = [...new TextEncoder().encode(word)].map((b) => letter.get(b)!);
    for (;;) {
      let best = -1, at = Infinity;
      for (let i = 0; i + 1 < parts.length; i++) {
        const r = rank.get(`${parts[i]} ${parts[i + 1]}`) ?? Infinity;
        if (r < at) { at = r; best = i; }
      }
      if (best < 0) break;
      parts.splice(best, 2, parts[best] + parts[best + 1]);
    }
    return parts.map((p) => ({ id: ids.get(p)!, text: new TextDecoder().decode(new Uint8Array([...p].map((c) => byte.get(c)!))) }));
  });
}

// ------------------------------------------------------------------ attention by hand

export type Pair = [number, number];
/** Our own numbers. The first number of each pair is about things that can break, the second about weather. */
export const HAND: { word: string; query: Pair; key: Pair; value: Pair }[] = [
  { word: "storm", query: [0, 1], key: [0, 2], value: [0, 1] },
  { word: "broke", query: [1, 1], key: [0.5, 0.5], value: [0.2, 0.4] },
  { word: "pole", query: [1, 0], key: [2, 0], value: [1, 0] },
  { word: "it", query: [2, 0], key: [0, 0], value: [0, 0] },
];

export function shares(scores: number[]): number[] {
  const top = Math.max(...scores), powers = scores.map((s) => Math.exp(s - top));
  const total = powers.reduce((a, b) => a + b, 0);
  return powers.map((p) => p / total);
}

/** What one word takes from itself and the words before it. */
export function lookBack(at: number, query: Pair) {
  const seen = HAND.slice(0, at + 1);
  const scores = seen.map((w) => (query[0] * w.key[0] + query[1] * w.key[1]) / Math.SQRT2);
  const powers = scores.map(Math.exp), share = shares(scores);
  const mix = [0, 1].map((d) => seen.reduce((sum, w, i) => sum + share[i] * w.value[d], 0)) as Pair;
  return { rows: seen.map((w, i) => ({ ...w, match: query[0] * w.key[0] + query[1] * w.key[1], score: scores[i], power: powers[i], share: share[i] })), total: powers.reduce((a, b) => a + b, 0), mix };
}

// ------------------------------------------------------------------ choosing a word

export type Scored = { word: string; score: number };
export type Setting = { t: number; best: number; keep: number[] };

/** Exact shares of the kept words. `setting.best` is the best word's share among all 50,257, so the rest need not be here.
 *  With top-p, only the first `kept` words stay in, and their shares are scaled up to 100%. */
export function choose(words: Scored[], setting: Setting, topP: number, kept: number) {
  const raw = words.map((w) => setting.best * Math.exp((w.score - words[0].score) / setting.t));
  if (topP >= 1) return raw;
  const known = raw.slice(0, kept).reduce((a, b) => a + b, 0);
  const left = kept <= words.length ? known : topP; // beyond the saved words, the shares left in add up to just over top-p
  return raw.map((p, i) => (i < kept ? p / left : 0));
}

/** Draws `n` words. The last count is for every word that is not in the list. */
export function draw(chances: number[], n: number, random: () => number = Math.random): number[] {
  const counts = Array(chances.length + 1).fill(0) as number[];
  for (let k = 0; k < n; k++) {
    let r = random(), i = 0;
    while (i < chances.length && r >= chances[i]) r -= chances[i++];
    counts[i]++;
  }
  return counts;
}

// ------------------------------------------------------------------ a model that learns

export const OLD_TEXT = ["the storm broke the pole", "the storm broke the line", "the crew fixed the pole", "the crew fixed the line"];
export const NEW_TEXT = ["the drone checked the pole", "the drone checked the line"];
const END = "(end)";
export const WORDS = [...new Set([...OLD_TEXT, ...NEW_TEXT].flatMap((s) => s.split(" "))), END];
/** The model: one row per word, with a score for every word that could follow. */
export type Weights = number[][];
export const RATE = 4;

const steps = (text: string[]): [number, number][] => text.flatMap((s) => {
  const ids = [...s.split(" "), END].map((w) => WORDS.indexOf(w));
  return ids.slice(1).map((id, i) => [ids[i], id] as [number, number]);
});

/** How surprised the model is by a text, on average per word: minus the natural logarithm of the share it gave the real word. */
export function loss(w: Weights, text: string[]): number {
  const all = steps(text);
  return all.reduce((sum, [from, to]) => sum - Math.log(shares(w[from])[to]), 0) / all.length;
}

/** One round: guess every next word, then move every score by rate × (what happened − what was guessed). */
export function learn(w: Weights, text: string[]): Weights {
  const all = steps(text), next = w.map((row) => [...row]);
  for (const [from, to] of all) shares(w[from]).forEach((p, i) => { next[from][i] += (RATE / all.length) * ((i === to ? 1 : 0) - p); });
  return next;
}

export const untrained = (): Weights => WORDS.map(() => WORDS.map(() => 0));

/** The weights after every round, starting with the ones given. */
export function rounds(start: Weights, text: string[], n: number): Weights[] {
  const out = [start];
  for (let i = 0; i < n; i++) out.push(learn(out[i], text));
  return out;
}
export const after = (w: Weights, word: string) => shares(w[WORDS.indexOf(word)]).map((p, i) => ({ word: WORDS[i], p })).sort((a, b) => b.p - a.p);
