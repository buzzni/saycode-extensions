import type { ExtensionChannelApprovalButtons, ExtensionChannelApprovalFormatResult, ExtensionChannelReplyFormatRequest } from '@buzzni/saycode-extension-sdk'

/**
 * Renders Core's approval or question prompt as one Slack Block Kit message, embedding Core's own
 * `approvalHandle`/labels verbatim into `action_id` so its inbound mapping can read them back
 * without trusting anything this adapter added. Bounds below are Slack's documented Block Kit
 * limits and Discord's `custom_id` cap (see Discord's `approval.ts`), not values this package
 * chose; Core's own strict validator is the real gate and is not owned here.
 */

const MAX_HANDLE_LENGTH = 80
const MAX_LABEL_LENGTH = 75
/** Slack's own documented cap for a section block's `text`, independent of any caller limit. */
const MAX_SECTION_TEXT_LENGTH = 3000

export class SlackApprovalFormatError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SlackApprovalFormatError'
  }
}

function assertBounded(value: string, max: number, field: string): void {
  if (typeof value !== 'string' || value.length === 0) {
    throw new SlackApprovalFormatError(`${field} must be a non-empty string`)
  }
  if (value.length > max) throw new SlackApprovalFormatError(`${field} exceeds ${max} characters`)
}

export function formatSlackApproval(
  input: Pick<ExtensionChannelReplyFormatRequest, 'text' | 'maxChunkUtf16Units' | 'maxChunks'> & {
    approval: ExtensionChannelApprovalButtons
  },
): ExtensionChannelApprovalFormatResult {
  if (!Number.isInteger(input.maxChunkUtf16Units) || input.maxChunkUtf16Units < 1) {
    throw new SlackApprovalFormatError('maxChunkUtf16Units must be a positive integer')
  }
  if (!Number.isInteger(input.maxChunks) || input.maxChunks < 1) {
    throw new SlackApprovalFormatError('maxChunks must be a positive integer')
  }
  if (input.text.length === 0) throw new SlackApprovalFormatError('text must not be empty')
  // The result type carries exactly one chunk, so a caller-generous `maxChunkUtf16Units` must not
  // let text past what Slack's own section block actually accepts — the platform cap always wins,
  // never just the caller's.
  const effectiveLimit = Math.min(input.maxChunkUtf16Units, MAX_SECTION_TEXT_LENGTH)
  if (input.text.length > effectiveLimit) {
    throw new SlackApprovalFormatError(
      `approval text exceeds the ${effectiveLimit}-unit limit (chunk budget ${input.maxChunkUtf16Units}, Slack section cap ${MAX_SECTION_TEXT_LENGTH})`,
    )
  }
  assertBounded(input.approval.approvalHandle, MAX_HANDLE_LENGTH, 'approvalHandle')
  const buttons = slackButtons(input.approval)
  for (const button of buttons) assertBounded(button.label, MAX_LABEL_LENGTH, 'label')

  return {
    chunks: [input.text],
    blocks: [
      { type: 'section', text: { type: 'plain_text', text: input.text } },
      {
        type: 'actions',
        elements: buttons.map(({ id, label }) => ({ type: 'button' as const, action_id: id, text: { type: 'plain_text' as const, text: label } })),
      },
    ],
  }
}

/** Core's buttons and the ids its inbound mapping reads back: `approve`/`deny`, or `answer` with the option's place. */
function slackButtons(approval: ExtensionChannelApprovalButtons): { id: string; label: string }[] {
  const handle = approval.approvalHandle
  if (approval.optionLabels === undefined) {
    return [
      { id: `saycode:approve:${handle}`, label: approval.approveLabel },
      { id: `saycode:deny:${handle}`, label: approval.denyLabel },
    ]
  }
  if (approval.optionLabels.length < 2 || approval.optionLabels.length > 5) throw new SlackApprovalFormatError('a question needs 2 to 5 options')
  return approval.optionLabels.map((label, index) => ({ id: `saycode:answer:${handle}:${index}`, label }))
}
