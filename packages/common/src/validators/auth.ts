import z from "zod"

export const usernameValidator = z
  .string()
  .trim()
  .min(1, "errors:auth.usernameTooShort")
  .max(20, "errors:auth.usernameTooLong")
  .refine(
    (value) => /[\p{L}\p{N}\p{S}\p{P}]/u.test(value),
    "errors:auth.usernameTooShort",
  )

export const inviteCodeValidator = z
  .string()
  .length(4, "errors:auth.invalidInviteCode")
