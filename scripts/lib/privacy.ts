export type PrivacyPattern = { code: string; label: string; pattern: RegExp }

export const privatePatterns: readonly PrivacyPattern[] = [
  { code: 'home-path', label: 'unix home path', pattern: /\/(?:home|Users)\/[a-zA-Z0-9._-]+/ },
  { code: 'home-path', label: 'windows user path', pattern: /[A-Za-z]:\\Users\\[a-zA-Z0-9._-]+/ },
  { code: 'email-address', label: 'email address', pattern: /\b[a-zA-Z0-9._%+-]+@(?!example\.(?:com|org|net|invalid)\b)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/ },
  { code: 'internal-host', label: 'tailscale host', pattern: /\b[a-zA-Z0-9-]+\.ts\.net\b/i },
  { code: 'private-ip', label: 'private RFC1918 IP', pattern: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b(?!\/\d)/ }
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
