import { describe, expect, it } from 'vitest'
import { bm25Scores } from '../server/rag/bm25.js'
import { cosineSimilarity, reciprocalRankFusion, retrieve } from '../server/rag/retriever.js'
import { tokenize } from '../server/rag/tokenize.js'
import { embedder, ingestText } from './helpers.js'

describe('tokenize', () => {
  it('keeps identifiers whole as well as split, and drops stopwords', () => {
    expect(tokenize('What is the KG-400?')).toEqual(['kg-400', 'kg', '400'])
  })
  it('keeps decimals whole and ignores thousands separators', () => {
    expect(tokenize('99.95 of 25,000')).toEqual(['99.95', '25000'])
  })
  it('folds plurals so singular queries match', () => {
    expect(tokenize('gateways policies status')).toEqual(['gateway', 'policy', 'status'])
  })
})

describe('bm25Scores', () => {
  it('matches a hand-computed score', () => {
    // N=2, df=1 → idf = ln(1 + 1.5/1.5) = ln 2. Equal lengths, tf=1 → the tf part is 2.2/2.2 = 1.
    const [first, second] = bm25Scores('apple', ['apple pear', 'plum pear'])
    expect(first).toBeCloseTo(Math.log(2), 10)
    expect(second).toBe(0)
  })
  it('weights rare terms above common ones', () => {
    const scores = bm25Scores('common rare', ['common x', 'common y', 'rare z', 'common w'])
    expect(scores.indexOf(Math.max(...scores))).toBe(2)
  })
  it('prefers the shorter of two documents with equal term counts', () => {
    const [short, long] = bm25Scores('apple', ['apple pie', 'apple pie with many other extra ingredients'])
    expect(short).toBeGreaterThan(long!)
  })
})

describe('reciprocalRankFusion', () => {
  it('sums 1/(k + rank) over the lists', () => {
    const scores = reciprocalRankFusion([['a', 'b'], ['b', 'c']], 60)
    expect(scores.get('a')).toBeCloseTo(1 / 61, 12)
    expect(scores.get('b')).toBeCloseTo(1 / 62 + 1 / 61, 12)
    expect(scores.get('c')).toBeCloseTo(1 / 62, 12)
  })
  it('ranks agreement between lists above a single first place', () => {
    const scores = reciprocalRankFusion([['x', 'both'], ['y', 'both']])
    expect(scores.get('both')).toBeGreaterThan(scores.get('x')!)
  })
})

describe('retrieve', () => {
  it('reports both scores and orders by the fused one', async () => {
    const doc = await ingestText('specs.md', '# Power\n\nThe unit draws 18 W.\n\n# Range\n\nThe radio reaches 40 metres.\n\n# Color\n\nIt is grey.')
    const results = await retrieve('How far does the radio reach?', doc.chunks, embedder, { topK: 3 })
    expect(results[0]!.chunk.section).toBe('Range')
    expect(results[0]!.scores).toMatchObject({ bm25Rank: 1, denseRank: 1 })
    expect(results.map((r) => r.scores.rrf)).toEqual(results.map((r) => r.scores.rrf).toSorted((a, b) => b - a))
  })
  it('gives no lexical rank to chunks that share no term with the query', async () => {
    const doc = await ingestText('a.md', '# One\n\nalpha\n\n# Two\n\nbeta')
    const results = await retrieve('alpha', doc.chunks, embedder, { topK: 5 })
    expect(results.find((r) => r.chunk.section === 'Two')!.scores).toMatchObject({ bm25: null, bm25Rank: null })
  })
  it('returns nothing for an empty index', async () => {
    expect(await retrieve('x', [], embedder, { topK: 5 })).toEqual([])
  })
})

it('cosineSimilarity handles parallel, orthogonal and zero vectors', () => {
  expect(cosineSimilarity([1, 2], [2, 4])).toBeCloseTo(1)
  expect(cosineSimilarity([1, 0], [0, 1])).toBe(0)
  expect(cosineSimilarity([0, 0], [1, 1])).toBe(0)
})
