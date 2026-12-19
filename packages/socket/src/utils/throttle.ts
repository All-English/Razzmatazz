export const BROADCAST_INTERVAL_MS = 250

export interface ThrottledFn {
  (): void
  cancel: () => void
}

export const throttle = (
  fn: () => void,
  intervalMs = BROADCAST_INTERVAL_MS,
): ThrottledFn => {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending = false

  const invoke = () => {
    fn()
    timer = setTimeout(() => {
      timer = null

      if (pending) {
        pending = false
        invoke()
      }
    }, intervalMs)
  }

  const run = () => {
    if (timer !== null) {
      pending = true

      return
    }

    invoke()
  }

  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }

    pending = false
  }

  return Object.assign(run, { cancel })
}
