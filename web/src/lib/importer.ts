/**
 * WhatsApp "Export chat" .txt parser.
 *
 * Supported line formats (Android & iOS exports):
 *   [DD/MM/YY, HH:MM:SS AM] Sender Name: message text
 *   [DD/MM/YY, HH:MM:SS] Sender Name: message text
 *   DD/MM/YY, HH:MM - Sender Name: message text
 *
 * Direction is NOT marked in text exports, so everything imports as
 * incoming. Attachments/media lines are kept as their placeholder text —
 * no media is imported. System lines are skipped.
 */

export interface ImportedMessage {
  /** ISO-8601 UTC timestamp */
  ts: string
  sender: string
  text: string
}

export interface ImportResult {
  messages: ImportedMessage[]
  skippedLines: number
}

const LINE_RE =
  /^\[?(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?\]?\s*[-–—~]?\s*(.*)$/i

// Lines that are export boilerplate, not messages.
const SKIP_RE =
  /end-to-end encrypted|messages and calls|exported chat|chat history|this chat was exported/i

function parseTimestamp(
  d: string, m: string, y: string, hh: string, mm: string, ss: string | undefined, ampm: string | undefined
): Date | null {
  let year = parseInt(y, 10)
  if (y.length === 2) year += 2000
  let hour = parseInt(hh, 10)
  const minute = parseInt(mm, 10)
  const second = ss ? parseInt(ss, 10) : 0
  if (ampm) {
    const pm = ampm.toLowerCase() === 'pm'
    if (hour === 12) hour = pm ? 12 : 0
    else if (pm) hour += 12
  }
  const day = parseInt(d, 10)
  const month = parseInt(m, 10) - 1 // JS months are 0-based; exports are D/M
  if (month < 0 || month > 11 || day < 1 || day > 31 || hour > 23 || minute > 59) return null
  return new Date(Date.UTC(year, month, day, hour, minute, second))
}

export function parseWhatsAppExport(content: string): ImportResult {
  const messages: ImportedMessage[] = []
  let skipped = 0
  let last: ImportedMessage | null = null

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.replace(/[‎‏‪-‮]/g, '').trim()
    if (!line) continue
    if (SKIP_RE.test(line)) {
      skipped++
      continue
    }

    const match = LINE_RE.exec(line)
    if (match) {
      const [, d, mo, y, hh, mm, ss, ampm, rest] = match
      const ts = parseTimestamp(d, mo, y, hh, mm, ss, ampm)
      if (!ts || Number.isNaN(ts.getTime())) {
        skipped++
        continue
      }
      // "Sender: message" — split on the first colon.
      const colon = rest.indexOf(':')
      if (colon <= 0) {
        skipped++
        continue
      }
      const sender = rest.slice(0, colon).trim() || 'Unknown'
      const text = rest.slice(colon + 1).trim()
      last = { ts: ts.toISOString(), sender, text }
      messages.push(last)
      continue
    }

    // Continuation of a multi-line message.
    if (last && line) {
      last.text += '\n' + line
    } else {
      skipped++
    }
  }

  return { messages, skippedLines: skipped }
}

/** Stable dedup key for an imported message. */
export async function importDedupKey(parts: string[]): Promise<string> {
  const data = new TextEncoder().encode(parts.join('|'))
  const digest = await crypto.subtle.digest('SHA-256', data)
  return 'import-' + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
