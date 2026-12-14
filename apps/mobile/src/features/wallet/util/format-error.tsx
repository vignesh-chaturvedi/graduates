import { errorText } from '@/features/api/api'

/** Plain words for an error on the wallet screens, the same as the game screens use. */
export function formatError(error: unknown) {
  return errorText(error)
}
