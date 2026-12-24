import { tokenize } from './tokenize.js'

const K1 = 1.2
const B = 0.75

/** Okapi BM25 score of every document against the query, in input order. */
export function bm25Scores(query: string, documents: string[]): number[] {
  const terms = [...new Set(tokenize(query))]
  const tokenized = documents.map(tokenize)
  const averageLength = tokenized.reduce((sum, tokens) => sum + tokens.length, 0) / (tokenized.length || 1) || 1

  const frequencies = tokenized.map((tokens) => {
    const counts = new Map<string, number>()
    for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1)
    return counts
  })
  const idf = new Map(
    terms.map((term) => {
      const matching = frequencies.filter((counts) => counts.has(term)).length
      return [term, Math.log(1 + (documents.length - matching + 0.5) / (matching + 0.5))]
    }),
  )

  return frequencies.map((counts, index) => {
    const lengthNorm = K1 * (1 - B + (B * tokenized[index]!.length) / averageLength)
    return terms.reduce((score, term) => {
      const tf = counts.get(term) ?? 0
      return score + (idf.get(term)! * tf * (K1 + 1)) / (tf + lengthNorm)
    }, 0)
  })
}
