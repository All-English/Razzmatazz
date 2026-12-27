/**
 * Helper to check if a character is a punctuation or symbol character.
 */
const isPunctuationOrSymbol = (char: string): boolean =>
  /[\p{P}\p{S}]/u.test(char)

/**
 * Normalizes a string by converting to lowercase, removing spaces, and selectively
 * stripping punctuation characters that are not in the allowed set.
 */
function normalizeForComparison(
  str: string,
  allowedPunctuation: Set<string>,
): string {
  const normalizedStr = str.replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
  const lower = normalizedStr.toLowerCase()
  let result = ""

  for (const char of lower) {
    if (/\s/u.test(char)) {
      continue
    }

    if (isPunctuationOrSymbol(char) && !allowedPunctuation.has(char)) {
      continue
    }

    result += char
  }

  return result
}

/**
 * Collects all punctuation characters present in the chunks list.
 */
function getChunksPunctuation(chunks: string[]): Set<string> {
  const punctuationRegex = /[\p{P}\p{S}]/gu
  const set = new Set<string>()

  for (const chunk of chunks) {
    const normalizedChunk = chunk.replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    const matches = normalizedChunk.match(punctuationRegex)

    if (matches) {
      for (const char of matches) {
        set.add(char.toLowerCase())
      }
    }
  }

  return set
}

const MAX_DERIVATION_STEPS = 20_000

/**
 * Backtracking search to find a permutation of chunks that, when joined,
 * matches the correctSentence ignoring spacing and excluded punctuation.
 */
function findMatchingPermutation(
  sentence: string,
  chunks: string[],
): string[] | null {
  if (
    !sentence.trim() ||
    chunks.length === 0 ||
    chunks.some((c) => !c.trim())
  ) {
    return null
  }

  const allowedPunctuation = getChunksPunctuation(chunks)
  const target = normalizeForComparison(sentence, allowedPunctuation)

  if (target.length === 0) {
    return null
  }

  const normalizedChunks = chunks.map((chunk) =>
    normalizeForComparison(chunk, allowedPunctuation),
  )
  const totalNormalizedLength = normalizedChunks.reduce(
    (sum, part) => sum + part.length,
    0,
  )

  if (totalNormalizedLength !== target.length) {
    return null
  }

  const used = new Array<boolean>(chunks.length).fill(false)
  const path: string[] = []
  const failedStates = new Set<string>()
  let steps = 0

  function makeStateKey(offset: number): string {
    const remainingParts: string[] = []

    for (let i = 0; i < normalizedChunks.length; i += 1) {
      if (!used[i]) {
        remainingParts.push(normalizedChunks[i])
      }
    }

    remainingParts.sort()

    return `${offset}|${remainingParts.join("\u0000")}`
  }

  function dfs(offset: number): boolean {
    steps += 1

    if (steps > MAX_DERIVATION_STEPS) {
      return false
    }

    if (path.length === chunks.length) {
      return offset === target.length
    }

    const stateKey = makeStateKey(offset)

    if (failedStates.has(stateKey)) {
      return false
    }

    const seenAtDepth = new Set<string>()

    for (let i = 0; i < chunks.length; i += 1) {
      if (used[i]) {
        continue
      }

      const normChunk = normalizedChunks[i]

      if (seenAtDepth.has(normChunk)) {
        continue
      }

      seenAtDepth.add(normChunk)

      if (!target.startsWith(normChunk, offset)) {
        continue
      }

      used[i] = true
      path.push(chunks[i])

      if (dfs(offset + normChunk.length)) {
        return true
      }

      path.pop()
      used[i] = false

      if (steps > MAX_DERIVATION_STEPS) {
        return false
      }
    }

    failedStates.add(stateKey)

    return false
  }

  return dfs(0) ? path : null
}

/**
 * Arranges scrambled chunks into the correct order based on the target sentence.
 * Uses a selective punctuation-matching, Unicode-safe backtracking approach.
 */
export function deriveCorrectChunks(
  sentence: string,
  chunks: string[],
): string[] {
  const matched = findMatchingPermutation(sentence, chunks)

  return matched ?? []
}

/**
 * Checks if the chunks can be successfully derived to match the target sentence.
 */
export function isDerivationSuccessful(
  sentence: string,
  chunks: string[],
): boolean {
  return findMatchingPermutation(sentence, chunks) !== null
}

/**
 * Checks if the correctChunks sequence actually reconstructs the correctSentence
 * under the same normalized comparison rules.
 */
export function isValidChunksOrder(
  sentence: string,
  correctChunks: string[],
): boolean {
  if (
    !sentence.trim() ||
    correctChunks.length === 0 ||
    correctChunks.some((chunk) => !chunk.trim())
  ) {
    return false
  }

  const allowedPunctuation = getChunksPunctuation(correctChunks)
  const normalizedJoined = normalizeForComparison(
    correctChunks.join(""),
    allowedPunctuation,
  )
  const normalizedSentence = normalizeForComparison(
    sentence,
    allowedPunctuation,
  )

  if (normalizedSentence.length === 0) {
    return false
  }

  return normalizedJoined === normalizedSentence
}

/**
 * Helper to shuffle an array using Fisher-Yates algorithm.
 */
function shuffleArray<T>(array: T[]): T[] {
  const next = [...array]

  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    const temp = next[i]
    next[i] = next[j]
    next[j] = temp
  }

  return next
}

const abbreviations = new Set([
  // English
  "mr.",
  "mrs.",
  "dr.",
  "ms.",
  "vs.",
  "e.g.",
  "i.e.",
  "etc.",

  // Spanish
  "sr.",
  "sra.",
  "srta.",
  "dra.",
  "p.ej.",
  "p.",
  "ej.",
  "ee.uu.",

  // French
  "m.",
  "mme.",
  "ex.",

  // German
  "fr.",
  "hr.",
  "z.b.",
  "d.h.",
  "u.a.",
  "bzw.",
  "ca.",
  "v.a.",
  "sog.",

  // Italian
  "sig.",
  "sig.ra",
  "dott.",
  "prof.",
  "prof.ssa",
  "es.",
  "ecc.",
])

const splitBeforeWords = new Set([
  // Conjunctions
  "and",
  "but",
  "or",
  "because",
  "so",
  "although",
  "while",
  "since",
  "unless",
  "until",
  "if",
  "when",
  "yet",
  // Articles
  "a",
  "an",
  "the",
  // Demonstratives
  "this",
  "that",
  "these",
  "those",
  // Possessive Determiners
  // "my", "your", "his", "her", "its", "our", "their",
  // Prepositions
  "in",
  "on",
  "at",
  "to",
  "for",
  "with",
  "by",
  "from",
  "about",
  "of",
  "into",
  "onto",
  "through",
  "during",
  "before",
  "after",
  // Quantifiers & Distributives
  "some",
  "any",
  "many",
  "few",
  "all",
  "each",
  "every",
  "both",
  "either",
  "neither",

  // --- Korean Conjunctions & Determiners ---
  "그리고",
  "하지만",
  "그러나",
  "그렇지만",
  "그래서",
  "그러니까",
  "왜냐하면",
  "그러면",
  "그렇다면",
  "또는",
  "혹은",
  "아니면",
  "게다가",
  "이",
  "그",
  "저",
  "모든",
  "몇몇",
  "어떤",
  "각",
  "여러",
  "많은",

  // --- Spanish Conjunctions, Articles & Prepositions ---
  "y",
  "o",
  "pero",
  "porque",
  "entonces",
  "aunque",
  "si",
  "cuando",
  "el",
  "la",
  "los",
  "las",
  "un",
  "una",
  "este",
  "esta",
  "ese",
  "esa",
  "aquel",
  "aquella",
  "en",
  "de",
  "para",
  "por",
  "sobre",

  // --- French Conjunctions, Articles & Prepositions ---
  "et",
  "ou",
  "mais",
  "parce",
  "donc",
  "quand",
  "comme",
  "le",
  "les",
  "une",
  "ce",
  "cette",
  "ces",
  "avec",
  "sans",
  "dans",
  "sur",

  // --- German Conjunctions, Articles & Prepositions ---
  "und",
  "aber",
  "oder",
  "weil",
  "dass",
  "wenn",
  "als",
  "obwohl",
  "der",
  "das",
  "ein",
  "eine",
  "dieser",
  "diese",
  "dieses",
  "jener",
  "von",
  "zu",
  "für",
  "mit",
  "bei",
  "nach",
  "aus",

  // --- Italian Conjunctions, Articles & Prepositions ---
  "e",
  "ma",
  "perché",
  "quindi",
  "se",
  "quando",
  "il",
  "gli",
  "questo",
  "questa",
  "quello",
  "quella",
  "di",
  "da",
  "su",
  "tra",
  "fra",
])

/**
 * Splits a correct sentence into scrambled chunks.
 * If sentence has 5 words or fewer, splits word-by-word.
 * If it has more than 5 words, splits into phrases of 2-3 words,
 * respecting natural pause marks and clause conjunction boundaries.
 */
export function autoGenerateChunks(sentence: string): string[] {
  const cleanSentence = sentence.trim()

  if (!cleanSentence) {
    return []
  }

  const words = cleanSentence.split(/\s+/u)
  let baseChunks: string[] = []

  if (words.length <= 5) {
    baseChunks = words
  } else {
    const chunks: string[] = []
    let currentChunkWords: string[] = []

    for (let idx = 0; idx < words.length; idx += 1) {
      const word = words[idx]
      currentChunkWords.push(word)

      const nextWord = words[idx + 1]
      const lastChar = word.slice(-1)
      const cleanedForAbbr = word.toLowerCase().replace(/^["'“‘([]+/u, "")
      const isAbbreviation = abbreviations.has(cleanedForAbbr)
      const isPause = /[.,;:!?”"]/u.test(lastChar) && !isAbbreviation

      const isNextSplitWord =
        nextWord &&
        splitBeforeWords.has(nextWord.toLowerCase().replace(/[^\p{L}]/gu, ""))

      const shouldSplit =
        idx === words.length - 1 ||
        isPause ||
        isNextSplitWord ||
        currentChunkWords.length >= 3

      if (shouldSplit) {
        chunks.push(currentChunkWords.join(" "))
        currentChunkWords = []
      }
    }

    // Enforce a minimum of 4 chunks for phrase-based chunking
    while (chunks.length < 4) {
      let maxWordsIndex = -1
      let maxWordsCount = 0

      for (let j = 0; j < chunks.length; j += 1) {
        const wordCount = chunks[j].split(/\s+/u).length

        if (wordCount > maxWordsCount) {
          maxWordsCount = wordCount
          maxWordsIndex = j
        }
      }

      if (maxWordsCount <= 1) {
        break
      }

      const chunkToSplit = chunks[maxWordsIndex]
      const wordsInChunk = chunkToSplit.split(/\s+/u)
      const mid = Math.ceil(wordsInChunk.length / 2)
      const part1 = wordsInChunk.slice(0, mid).join(" ")
      const part2 = wordsInChunk.slice(mid).join(" ")

      chunks.splice(maxWordsIndex, 1, part1, part2)
    }

    baseChunks = chunks
  }

  if (baseChunks.length <= 1) {
    return [...baseChunks]
  }

  if (baseChunks.length === 2) {
    return [baseChunks[1], baseChunks[0]]
  }

  let shuffled = shuffleArray(baseChunks)
  let attempts = 0

  while (attempts < 10 && isValidChunksOrder(cleanSentence, shuffled)) {
    shuffled = shuffleArray(baseChunks)
    attempts += 1
  }

  return shuffled
}

const speechVerbs = new Set([
  "said",
  "says",
  "asked",
  "asks",
  "replied",
  "replies",
  "whispered",
  "whispers",
  "shouted",
  "shouts",
  "yelled",
  "yells",
  "cried",
  "cries",
  "thought",
  "thinks",
  "explained",
  "explains",
  "added",
  "adds",
  "called",
  "calls",
  "wrote",
  "writes",
  "stated",
  "states",
  "responded",
  "responds",
  "sighed",
  "sighs",
  "mumbled",
  "mumbles",
  "gasped",
  "gasps",
  "screamed",
  "screams",
])

const isCjkEndChar = (char: string | undefined): boolean =>
  char === "。" || char === "！" || char === "？"

const isClosingQuoteChar = (char: string | undefined): boolean =>
  char === '"' ||
  char === "”" ||
  char === "’" ||
  char === "'" ||
  char === "」" ||
  char === "』"

/**
 * Splits a paragraph or story into individual sentences.
 * Respects abbreviations and keeps quotes attached to sentences.
 */
export function splitIntoSentences(text: string): string[] {
  const result: string[] = []
  let currentSentence = ""

  const cleanText = text.replace(/\r\n/g, "\n").trim()

  if (!cleanText) {
    return []
  }

  const paragraphs = cleanText.split(/\n+/g)

  for (const para of paragraphs) {
    const trimmedPara = para.trim()

    if (!trimmedPara) {
      continue
    }

    let i = 0
    let quoteDepth = 0

    while (i < trimmedPara.length) {
      const char = trimmedPara[i]
      currentSentence += char

      const isInchMark =
        char === '"' &&
        quoteDepth === 0 &&
        i > 0 &&
        /\d/.test(trimmedPara[i - 1])

      if (char === "“" || char === "「" || char === "『") {
        quoteDepth += 1
      } else if (char === "”" || char === "」" || char === "』") {
        quoteDepth = Math.max(0, quoteDepth - 1)
      } else if (char === '"' && !isInchMark) {
        quoteDepth = quoteDepth > 0 ? quoteDepth - 1 : quoteDepth + 1
      }

      const isCjkEnd = isCjkEndChar(char)
      const isEndPunctuation =
        char === "." || char === "!" || char === "?" || isCjkEnd

      if (isEndPunctuation) {
        let nextIndex = i + 1

        while (
          nextIndex < trimmedPara.length &&
          isClosingQuoteChar(trimmedPara[nextIndex])
        ) {
          const nextChar = trimmedPara[nextIndex]

          currentSentence += nextChar

          if (nextChar === "”" || nextChar === "」" || nextChar === "』") {
            quoteDepth = Math.max(0, quoteDepth - 1)
          } else if (nextChar === '"') {
            quoteDepth = quoteDepth > 0 ? quoteDepth - 1 : quoteDepth + 1
          }

          i = nextIndex

          nextIndex += 1
        }

        const trimmedCurrent = currentSentence.trim()
        const words = trimmedCurrent.split(/\s+/)
        const lastWord = words[words.length - 1]?.toLowerCase() ?? ""
        const lastWordClean = lastWord.replace(/["'“”‘’()]/g, "")
        const isAbbr =
          abbreviations.has(lastWord) || abbreviations.has(lastWordClean)

        // Dialogue attribution detection only applies after a closing quote
        const endedWithClosingQuote = /["”'’」』]$/.test(trimmedCurrent)
        let isDialogueAttribution = false

        if (endedWithClosingQuote) {
          let nextWordStart = nextIndex

          while (
            nextWordStart < trimmedPara.length &&
            /\s/.test(trimmedPara[nextWordStart])
          ) {
            nextWordStart += 1
          }

          let nextWord = ""
          let tempIdx = nextWordStart

          while (
            tempIdx < trimmedPara.length &&
            /[\p{L}]/u.test(trimmedPara[tempIdx])
          ) {
            nextWord += trimmedPara[tempIdx]
            tempIdx += 1
          }

          let secondWordStart = tempIdx

          while (
            secondWordStart < trimmedPara.length &&
            /\s/.test(trimmedPara[secondWordStart])
          ) {
            secondWordStart += 1
          }

          let secondWord = ""
          tempIdx = secondWordStart

          while (
            tempIdx < trimmedPara.length &&
            /[\p{L}]/u.test(trimmedPara[tempIdx])
          ) {
            secondWord += trimmedPara[tempIdx]
            tempIdx += 1
          }

          const nextWordLower = nextWord.toLowerCase()
          const secondWordLower = secondWord.toLowerCase()
          const firstChar = nextWord.charAt(0)
          const isNextWordLowercase =
            nextWord.length > 0 &&
            nextWord.startsWith(firstChar.toLowerCase()) &&
            !nextWord.startsWith(firstChar.toUpperCase())

          isDialogueAttribution =
            isNextWordLowercase ||
            speechVerbs.has(nextWordLower) ||
            speechVerbs.has(secondWordLower)
        }

        const isEnd = isCjkEnd
          ? nextIndex >= trimmedPara.length ||
            !isCjkEndChar(trimmedPara[nextIndex])
          : nextIndex >= trimmedPara.length || /\s/.test(trimmedPara[nextIndex])
        const insideQuotes = quoteDepth > 0

        if (!isAbbr && isEnd && !isDialogueAttribution && !insideQuotes) {
          result.push(trimmedCurrent)
          currentSentence = ""
        }
      }

      i += 1
    }

    if (currentSentence.trim()) {
      result.push(currentSentence.trim())
      currentSentence = ""
    }
  }

  return result.filter((s) => s.length > 0)
}
