import { locationPatterns } from '../../runtime/scripts/lib/privacy.ts'
import type { PrivacyPattern } from '../../runtime/scripts/lib/privacy.ts'

export type { PrivacyPattern }

export const privatePatterns: readonly PrivacyPattern[] = [
  ...locationPatterns,
  { code: 'email-address', label: 'email address', pattern: /\b[a-zA-Z0-9._%+-]+@(?!example\.(?:com|org|net|invalid)\b)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/ }
]

export const deniedTerms: readonly { code: string; label: string; terms: readonly string[] }[] = [
  { code: 'denied-term', label: 'synthetic personal name', terms: ['Jordan Leakwell'] },
  { code: 'denied-term', label: 'synthetic employer name', terms: ['Leakwell Industries'] },
  { code: 'denied-term', label: 'private marker', terms: ['internal use only', 'do not distribute', 'company confidential'] },
  { code: 'private-tool', label: 'synthetic private tool name', terms: ['leakwell-cli', 'leakwell-agent'] }
]

const escape = (term: string) => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const guardPatterns: readonly PrivacyPattern[] = [
  ...privatePatterns,
  ...deniedTerms.flatMap(({ code, label, terms }) =>
    terms.map(term => ({ code, label: `${label} "${term}"`, pattern: new RegExp(`\\b${escape(term)}\\b`, 'i') })))
]
