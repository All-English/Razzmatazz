import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const localesDir = path.resolve(__dirname, "../src/locales")
const sourceLang = "en"
const targetLangs = ["de", "es", "fr", "it", "ja", "ko"]
const files = [
  "common.json",
  "errors.json",
  "game.json",
  "manager.json",
  "quizz.json",
]

const PLURAL_SUFFIX_RE = /_(zero|one|two|few|many|other)$/
const ORDINAL_SUFFIX_RE = /_ordinal_(zero|one|two|few|many|other)$/

// Normalize i18next plural/ordinal keys (e.g. rank_ordinal_one -> rank_ordinal,
// available_one -> available) so languages with different plural/ordinal rules
// are compared by their logical base key.
function normalizeKey(key) {
  return key.replace(PLURAL_SUFFIX_RE, "")
}

// Recursively collect all keys/paths from a locale JSON object.
function getKeys(obj, prefix = "") {
  const keys = []

  for (const key of Object.keys(obj)) {
    const fullPath = prefix ? `${prefix}.${key}` : key
    const value = obj[key]

    if (typeof value === "object" && value !== null && !Array.isArray(value)) {
      keys.push(...getKeys(value, fullPath))
    } else {
      keys.push(fullPath)
    }
  }

  return keys
}

let hasErrors = false

for (const file of files) {
  const sourcePath = path.join(localesDir, sourceLang, file)

  if (!fs.existsSync(sourcePath)) {
    console.error(`❌ Source English file not found: ${sourcePath}`)
    process.exit(1)
  }

  const sourceData = JSON.parse(fs.readFileSync(sourcePath, "utf8"))
  const sourceKeys = getKeys(sourceData)
  const sourceNormalizedKeys = [...new Set(sourceKeys.map(normalizeKey))]
  const sourceOrdinalBases = [
    ...new Set(
      sourceKeys.filter((k) => ORDINAL_SUFFIX_RE.test(k)).map(normalizeKey),
    ),
  ]

  for (const lang of targetLangs) {
    const targetPath = path.join(localesDir, lang, file)

    if (!fs.existsSync(targetPath)) {
      console.error(`❌ Missing locale file: ${targetPath}`)
      hasErrors = true

      continue
    }

    try {
      const targetData = JSON.parse(fs.readFileSync(targetPath, "utf8"))
      const targetRawKeys = new Set(getKeys(targetData))
      const targetNormalizedKeys = new Set([...targetRawKeys].map(normalizeKey))

      const missing = sourceNormalizedKeys.filter(
        (k) => !targetNormalizedKeys.has(k),
      )
      const missingOrdinalOther = sourceOrdinalBases
        .map((base) => `${base}_other`)
        .filter((k) => !targetRawKeys.has(k))

      const allMissing = [...new Set([...missing, ...missingOrdinalOther])]

      if (allMissing.length > 0) {
        console.error(`❌ [${lang}] ${file} is missing keys:`)

        for (const key of allMissing) {
          console.error(`   - ${key}`)
        }

        hasErrors = true
      }
    } catch (e) {
      console.error(`❌ Error parsing JSON file: ${targetPath}`)
      console.error(e)
      hasErrors = true
    }
  }
}

if (hasErrors) {
  console.error(
    "\n❌ Localization check failed: some translation keys are missing.",
  )
  process.exit(1)
} else {
  console.log("✅ Localization check passed: all languages are fully aligned.")
  process.exit(0)
}
