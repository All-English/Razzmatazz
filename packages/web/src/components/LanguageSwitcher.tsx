import * as Select from "@radix-ui/react-select"
import { Check, Globe } from "lucide-react"
import { useTranslation } from "react-i18next"

const LANGUAGES = [
  { code: "de", label: "Deutsch" },
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
  { code: "fr", label: "Français" },
  { code: "it", label: "Italiano" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
]

interface Props {
  onLanguageChange?: (_lang: string) => void
}

const LanguageSwitcher = ({ onLanguageChange }: Props) => {
  const { i18n, t } = useTranslation()
  const candidate = (i18n.resolvedLanguage ?? "en").slice(0, 2).toLowerCase()
  const normalizedLanguage = LANGUAGES.some((l) => l.code === candidate)
    ? candidate
    : "en"

  return (
    <Select.Root
      value={normalizedLanguage}
      onValueChange={(lang) => {
        void i18n.changeLanguage(lang)
        onLanguageChange?.(lang)
      }}
    >
      <Select.Trigger
        aria-label={t("game:selectLanguage", "Select language")}
        className="focus-visible:ring-primary flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2 py-1.5 text-sm font-semibold text-gray-600 hover:border-gray-300 focus:outline-none focus-visible:ring-2 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700"
      >
        <Globe className="size-4 text-gray-500 dark:text-zinc-400" />
        <Select.Value />
      </Select.Trigger>

      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={4}
          className="z-50 min-w-32 overflow-hidden rounded-lg border border-gray-200 bg-white shadow-md dark:border-zinc-800 dark:bg-zinc-900"
        >
          <Select.Viewport className="p-1">
            {LANGUAGES.map((l) => (
              <Select.Item
                key={l.code}
                value={l.code}
                className="flex cursor-pointer items-center justify-between gap-3 rounded-sm px-3 py-1.5 text-sm text-gray-700 outline-none hover:bg-gray-100 focus:bg-gray-100 data-[state=checked]:font-semibold dark:text-zinc-300 dark:hover:bg-zinc-800 dark:focus:bg-zinc-800"
              >
                <Select.ItemText>{l.label}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check className="size-3.5 text-gray-500" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}

export default LanguageSwitcher
