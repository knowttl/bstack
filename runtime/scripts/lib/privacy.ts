export type PrivacyPattern = { code: string; label: string; pattern: RegExp }

export const locationPatterns: readonly PrivacyPattern[] = [
  { code: 'home-path', label: 'unix home path', pattern: /\/(?:home|Users)\/[a-zA-Z0-9._-]+/ },
  { code: 'home-path', label: 'windows user path', pattern: /[A-Za-z]:\\Users\\[a-zA-Z0-9._-]+/ },
  { code: 'internal-host', label: 'tailscale host', pattern: /\b[a-zA-Z0-9-]+\.ts\.net\b/i },
  { code: 'private-ip', label: 'private RFC1918 IP', pattern: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b(?!\/\d)/ }
]
