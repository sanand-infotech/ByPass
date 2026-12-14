import { randomInt } from "node:crypto"

// No look-alike characters (0/O, 1/l/I), so a password read from an email is easy to type.
const LETTERS = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ"
const DIGITS = "23456789"

/** 12 characters with at least one letter and one digit (the first-password policy). */
export function temporaryPassword(length = 12): string {
  const all = LETTERS + DIGITS
  const chars = [LETTERS[randomInt(LETTERS.length)], DIGITS[randomInt(DIGITS.length)]]
  while (chars.length < length) chars.push(all[randomInt(all.length)])
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join("")
}
