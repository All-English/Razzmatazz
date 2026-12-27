import { createInviteCode } from "@razzia/socket/utils/game"

type InviteCodeChecker = (_code: string) => boolean

const DEFAULT_MAX_ATTEMPTS = 500
const checkers = new Set<InviteCodeChecker>()

export const registerInviteCodeChecker = (checker: InviteCodeChecker): void => {
  checkers.add(checker)
}

export const isInviteCodeTaken = (code: string): boolean => {
  for (const checker of checkers) {
    if (checker(code)) {
      return true
    }
  }

  return false
}

export const allocateInviteCode = (
  extraCheck?: InviteCodeChecker,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
): string => {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const code = createInviteCode(4)

    if (!isInviteCodeTaken(code) && !extraCheck?.(code)) {
      return code
    }
  }

  throw new Error("Unable to allocate unique invite code")
}
