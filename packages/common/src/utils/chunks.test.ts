import { describe, expect, it } from "vitest"
import {
  autoGenerateChunks,
  deriveCorrectChunks,
  isDerivationSuccessful,
  isValidChunksOrder,
  splitIntoSentences,
} from "./chunks"

const hasMultiWordChunk = (chunk: string): boolean =>
  chunk.split(/\s+/).length > 1

describe("deriveCorrectChunks", () => {
  it("arranges simple scrambled chunks into the correct sentence order", () => {
    const sentence = "It is a big ball of gas."
    const scrambled = ["of gas.", "It", "a big ball", "is"]

    const result = deriveCorrectChunks(sentence, scrambled)

    expect(result).toEqual(["It", "is", "a big ball", "of gas."])
  })

  it("handles punctuation and case normalization", () => {
    const sentence = 'He said, "Hello!"'
    const scrambled = ['"hello!"', "he", "said,"]

    const result = deriveCorrectChunks(sentence, scrambled)

    expect(result).toEqual(["he", "said,", '"hello!"'])
  })

  it("returns empty array if matching permutation cannot be found", () => {
    const sentence = "This is a sentence."
    const scrambled = ["This", "is", "wrong", "chunks"]

    const result = deriveCorrectChunks(sentence, scrambled)

    expect(result).toEqual([])
  })

  it("terminates quickly on many repeated or ambiguous chunks without exponential freeze", () => {
    const repeatedChunks = Array.from({ length: 16 }, () => "a")

    expect(
      deriveCorrectChunks("aaaaaaaaaaaaaaaa", repeatedChunks),
    ).toHaveLength(16)
    expect(deriveCorrectChunks("aaaaaaaaaaaaaaab", repeatedChunks)).toEqual([])

    const adversarialChunks = [
      "a",
      "aa",
      "a",
      "aa",
      "a",
      "aa",
      "a",
      "aa",
      "a",
      "aa",
      "a",
      "aa",
      "x",
    ]

    expect(
      deriveCorrectChunks("aaaaaaaaaaaaaaaaaay", adversarialChunks),
    ).toEqual([])
  })
})

describe("isDerivationSuccessful", () => {
  it("returns true when a valid permutation exists", () => {
    expect(isDerivationSuccessful("Hello world", ["world", "Hello"])).toBe(true)
  })

  it("returns false when chunks cannot reconstruct the sentence", () => {
    expect(isDerivationSuccessful("Hello world", ["world", "wrong"])).toBe(
      false,
    )
  })
})

describe("isValidChunksOrder", () => {
  it("returns true for correctly ordered chunks", () => {
    expect(isValidChunksOrder("I love coding", ["I", "love", "coding"])).toBe(
      true,
    )
  })

  it("returns false for incorrectly ordered, whitespace-only, or punctuation-only inputs", () => {
    expect(isValidChunksOrder("I love coding", ["love", "I", "coding"])).toBe(
      false,
    )
    expect(isValidChunksOrder("I love", ["I", "   ", "love"])).toBe(false)
    expect(isValidChunksOrder("...", ["a"])).toBe(false)
  })
})

describe("splitIntoSentences", () => {
  it("splits standard paragraph into sentences", () => {
    const text = "Hello! This is Razzmatazz. Are you ready to play?"
    const result = splitIntoSentences(text)

    expect(result).toEqual([
      "Hello!",
      "This is Razzmatazz.",
      "Are you ready to play?",
    ])
  })

  it("handles abbreviations and does not split on them", () => {
    const text = "Dr. Smith went to the store. It cost $5.00 etc. or something."
    const result = splitIntoSentences(text)

    expect(result).toEqual([
      "Dr. Smith went to the store.",
      "It cost $5.00 etc. or something.",
    ])
  })

  it("keeps quotes attached to the sentence", () => {
    const text = 'She asked, "Are you ready?" "Yes," I replied.'
    const result = splitIntoSentences(text)

    expect(result).toEqual(['She asked, "Are you ready?"', '"Yes," I replied.'])
  })

  it("handles dialogue attribution only after closing quotes", () => {
    const dialogue = '"I am ready," said John. "Me too," replied Sarah.'

    expect(splitIntoSentences(dialogue)).toEqual([
      '"I am ready," said John.',
      '"Me too," replied Sarah.',
    ])

    const quotedTag = '"Wait!" shouted Mary. The door slammed.'

    expect(splitIntoSentences(quotedTag)).toEqual([
      '"Wait!" shouted Mary.',
      "The door slammed.",
    ])

    const nonDialogue = "The sun rose. John said hello."

    expect(splitIntoSentences(nonDialogue)).toEqual([
      "The sun rose.",
      "John said hello.",
    ])
  })

  it("splits CJK sentence terminators and does not get stuck on inch marks", () => {
    const cjk = "今日は晴れです。明日も晴れる！本当ですか！？はい。"

    expect(splitIntoSentences(cjk)).toEqual([
      "今日は晴れです。",
      "明日も晴れる！",
      "本当ですか！？",
      "はい。",
    ])

    const inches = 'The board is 12" wide. Next sentence.'

    expect(splitIntoSentences(inches)).toEqual([
      'The board is 12" wide.',
      "Next sentence.",
    ])
  })
})

describe("autoGenerateChunks", () => {
  it("splits short sentence word by word and deterministically swaps 2 chunks", () => {
    const sentence = "This is a cat."
    const chunks = autoGenerateChunks(sentence)

    expect(chunks.length).toBe(4)
    expect(chunks).toContain("This")
    expect(chunks).toContain("is")
    expect(chunks).toContain("a")
    expect(chunks).toContain("cat.")

    expect(autoGenerateChunks("Hello world.")).toEqual(["world.", "Hello"])
  })

  it("splits longer sentences into phrases without breaking on abbreviations or apostrophes", () => {
    const sentence =
      "When the sun shines tomorrow, we will go to the park and have a nice picnic."
    const chunks = autoGenerateChunks(sentence)

    expect(chunks.length).toBeGreaterThanOrEqual(4)
    expect(chunks.some(hasMultiWordChunk)).toBe(true)

    const withQuotedAbbr =
      '"Dr. Smith saw the teachers\' books today in class."'
    const abbrChunks = autoGenerateChunks(withQuotedAbbr)

    expect(isDerivationSuccessful(withQuotedAbbr, abbrChunks)).toBe(true)
  })
})
