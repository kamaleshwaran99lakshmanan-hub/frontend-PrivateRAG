const STOPWORDS = new Set(
  ('a an and are as at be been but by can could did do does for from had has have how i if in into is it its may ' +
    'me my of on or our shall should so such than that the their them then there these they this those to us was we ' +
    'were what when where which while who whom why will with would you your').split(' '),
)

/** Light plural folding only. A full stemmer hurts identifiers such as `TLS` or `KB-DS`. */
function fold(token: string): string {
  if (token.length > 4 && token.endsWith('ies')) return `${token.slice(0, -3)}y`
  if (token.length > 3 && /[^su]s$/.test(token)) return token.slice(0, -1)
  return token
}

/**
 * Lowercased search terms. Compound identifiers and numbers (`HG-400`, `99.95`,
 * `v2.3`) are kept whole for exact matches and also split for partial ones.
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = []
  // Join thousands separators so "1,200" and "1200" match.
  const normalized = text.normalize('NFKC').toLowerCase().replace(/(\d),(?=\d{3}\b)/g, '$1')
  for (const match of normalized.matchAll(/[\p{L}\p{N}]+(?:[.\-_/][\p{L}\p{N}]+)*/gu)) {
    const whole = match[0]
    const parts = whole.split(/[.\-_/]/)
    if (parts.length > 1) tokens.push(whole)
    // Splitting "99.95" into "99" and "95" would only add noise.
    if (parts.length > 1 && /^[\d.]+$/.test(whole)) continue
    for (const part of parts) if (!STOPWORDS.has(part)) tokens.push(fold(part))
  }
  return tokens
}

/**
 * Provider-neutral token estimate used for budgets. Exact counts depend on the
 * model's tokenizer; taking the larger of two estimates errs toward staying under budget.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0
  const pieces = text.match(/[\p{L}]+|\p{N}{1,3}|[^\s\p{L}\p{N}]/gu)?.length ?? 0
  return Math.ceil(Math.max(text.length / 4, pieces))
}
