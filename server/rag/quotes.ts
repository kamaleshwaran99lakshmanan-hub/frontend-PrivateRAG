/** Folds differences that don't change what a quote says: case, whitespace, typography and Markdown markup. */
export function normalizeQuote(text: string): string {
  return text
    .normalize('NFKC')
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[*`]/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

const MIN_QUOTE_LENGTH = 3

/** Deterministic: does the quoted span literally occur in the source? No model involved. */
export function quoteExists(quote: string, source: string): boolean {
  // Quotation marks, ellipses and closing punctuation belong to the quoting, not to the source:
  // "down for 15 seconds." is a fair quote of "down for 15 seconds, and switches back".
  const needle = normalizeQuote(quote).replace(/^["'.\s]+|["'.,;:\s]+$/g, '')
  if (needle.length < MIN_QUOTE_LENGTH) return false
  const haystack = normalizeQuote(source)
  const isWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char)
  // The match must fall on word boundaries, or "5 hours" would verify against "15 hours" or "0.5 hours".
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    const cutsNumber = /\d[.,]$/.test(haystack.slice(0, at)) && /^\d/.test(needle)
    const cutsStart = cutsNumber || (isWord(haystack[at - 1]) && isWord(needle[0]))
    const cutsEnd = isWord(haystack[at + needle.length]) && isWord(needle.at(-1))
    if (!cutsStart && !cutsEnd) return true
  }
  return false
}
