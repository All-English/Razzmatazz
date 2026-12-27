import { MEDIA_TYPES } from "@razzia/common/constants"
import type { QuestionMedia as QuestionMediaType } from "@razzia/common/types/game"
import { useAudioStore } from "@razzia/web/features/game/stores/audio"
import { AlertCircle } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  media?: QuestionMediaType
  alt?: string
  autoPlay?: boolean
}

const SAFE_MEDIA_URL_RE = /^(?:https?:\/\/|\/(?!\/))/iu

export const isSafeMediaUrl = (url: string | undefined): boolean => {
  if (!url) {
    return false
  }

  return SAFE_MEDIA_URL_RE.test(url.trim())
}

const QuestionMedia = ({ media, alt = "", autoPlay = true }: Props) => {
  const { t } = useTranslation()
  const { volume, muted } = useAudioStore()
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const trimmedUrl = media?.url.trim() ?? ""
  const isMuted = muted || volume === 0
  const effectiveVolume = isMuted ? 0 : volume

  useEffect(() => {
    const syncElement = (el: HTMLMediaElement | null) => {
      if (!el) {
        return
      }

      el.volume = effectiveVolume
      el.muted = isMuted
    }

    syncElement(videoRef.current)
    syncElement(audioRef.current)
  }, [effectiveVolume, isMuted, trimmedUrl, media?.type])

  if (!media?.type || !isSafeMediaUrl(trimmedUrl)) {
    return null
  }

  if (failedUrl === trimmedUrl) {
    return (
      <div
        role="status"
        className="my-2 inline-flex items-center gap-2 rounded-xl border border-amber-300/35 bg-black/45 px-4 py-2.5 text-sm font-semibold text-amber-200 shadow-md backdrop-blur-md"
      >
        <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
        <span>{t("game:mediaLoadError", "Media could not be loaded")}</span>
      </div>
    )
  }

  if (media.type === MEDIA_TYPES.IMAGE) {
    return (
      <img
        alt={alt}
        src={trimmedUrl}
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(trimmedUrl)}
        className="max-h-60 w-auto rounded-md sm:max-h-100"
      />
    )
  }

  if (media.type === MEDIA_TYPES.VIDEO) {
    return (
      <div className="my-2 flex w-full justify-center px-4">
        <video
          ref={videoRef}
          className="aspect-video max-h-60 w-auto rounded-md sm:max-h-100"
          src={trimmedUrl}
          autoPlay={autoPlay}
          muted={isMuted}
          playsInline
          controls
          onError={() => setFailedUrl(trimmedUrl)}
        />
      </div>
    )
  }

  return (
    <div className="my-2 flex w-full justify-center px-4">
      <audio
        ref={audioRef}
        className="w-full max-w-md rounded-md"
        src={trimmedUrl}
        autoPlay={autoPlay}
        muted={isMuted}
        controls
        onError={() => setFailedUrl(trimmedUrl)}
      />
    </div>
  )
}

export default QuestionMedia
