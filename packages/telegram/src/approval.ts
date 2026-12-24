import type { ExtensionChannelApprovalButtons, ExtensionChannelApprovalFormatResult, ExtensionChannelReplyFormatRequest } from '@buzzni/saycode-extension-sdk'

/**
 * Renders Core's approval or question prompt as one Telegram message with an inline keyboard, embedding Core's own
 * `approvalHandle`/labels verbatim into `callback_data` so its inbound mapping can read them back without trusting
 * anything this adapter added. Bounds are Telegram's documented ones; Core's strict validator is the real gate.
 */

const MAX_CALLBACK_DATA_BYTES = 64
const MAX_LABEL_LENGTH = 75
/** Telegram's own cap for a message's text, independent of any caller limit. */
const MAX_TEXT_LENGTH = 4096

export class TelegramApprovalFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TelegramApprovalFormatError'
  }
}

export function formatTelegramApproval(
  input: Pick<ExtensionChannelReplyFormatRequest, 'text' | 'maxChunkUtf16Units' | 'maxChunks'> & {
    approval: ExtensionChannelApprovalButtons
  },
): ExtensionChannelApprovalFormatResult {
  if (!Number.isInteger(input.maxChunkUtf16Units) || input.maxChunkUtf16Units < 1) {
    throw new TelegramApprovalFormatError('maxChunkUtf16Units must be a positive integer')
  }
  if (!Number.isInteger(input.maxChunks) || input.maxChunks < 1) {
    throw new TelegramApprovalFormatError('maxChunks must be a positive integer')
  }
  if (input.text.length === 0) throw new TelegramApprovalFormatError('text must not be empty')
  // One message: a decision split across two is one the person can answer from neither.
  const limit = Math.min(input.maxChunkUtf16Units, MAX_TEXT_LENGTH)
  if (input.text.length > limit) throw new TelegramApprovalFormatError(`approval text exceeds the ${limit}-unit limit`)
  return { chunks: [input.text], replyMarkup: { inline_keyboard: telegramRows(input.approval) } }
}

/** Approve and deny side by side; a question's options one per row, where a longer label can still be read. */
function telegramRows(approval: ExtensionChannelApprovalButtons): { text: string; callback_data: string }[][] {
  const handle = approval.approvalHandle
  if (typeof handle !== 'string' || handle.length === 0) throw new TelegramApprovalFormatError('approvalHandle must be a non-empty string')
  if (approval.optionLabels === undefined) {
    return [[button(approval.approveLabel, `saycode:approve:${handle}`), button(approval.denyLabel, `saycode:deny:${handle}`)]]
  }
  if (approval.optionLabels.length < 2 || approval.optionLabels.length > 5) throw new TelegramApprovalFormatError('a question needs 2 to 5 options')
  return approval.optionLabels.map((label, index) => [button(label, `saycode:answer:${handle}:${index}`)])
}

function button(text: string, data: string): { text: string; callback_data: string } {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_LABEL_LENGTH) {
    throw new TelegramApprovalFormatError(`label must be 1 to ${MAX_LABEL_LENGTH} characters`)
  }
  if (new TextEncoder().encode(data).length > MAX_CALLBACK_DATA_BYTES) {
    throw new TelegramApprovalFormatError(`callback data exceeds ${MAX_CALLBACK_DATA_BYTES} bytes`)
  }
  return { text, callback_data: data }
}
