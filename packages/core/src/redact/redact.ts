// Hides secrets and personal data. Logs can contain anything, and the facts are
// sent to an LLM, which may run at another company.
//
// This finds common patterns. It can't recognise every secret, so apps should
// still avoid logging them in the first place.

// Order matters: "Authorization: Bearer abc" must be handled before the general
// "name: value" rule, which would hide only the word "Bearer".
const RULES: [pattern: RegExp, replacement: string][] = [
  // Private keys. The end marker can be missing when a long text was cut off.
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, "<secret>"],
  // Passwords in URLs: postgres://user:password@host
  [/:\/\/[^\s/@]+@/g, "://<secret>@"],
  // Login headers and cookies
  [/\b(?:bearer|basic)\s+[\w.~+/=-]{8,}/gi, "<secret>"],
  [/\b((?:set-)?cookie["']?\s*[:=]\s*)[^\n]+/gi, "$1<secret>"],
  // Tokens with a well-known shape: JWT, OpenAI/Anthropic/Stripe, GitHub, Slack, AWS, Google
  [/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, "<secret>"],
  [/\b(?:sk|pk|rk)[-_][\w-]{10,}/g, "<secret>"],
  [/\b(?:gh[a-z]_|github_pat_)\w{10,}/g, "<secret>"],
  [/\bxox[a-z]-[\w-]{10,}/g, "<secret>"],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, "<secret>"],
  [/\bAIza[\w-]{30,}/g, "<secret>"],
  // Anything named like a secret: DB_PASSWORD=abc, "apiKey": "abc", token: abc.
  // The \\ parts are for JSON inside JSON, where quotes look like \"
  [
    /((?:password|passwd|pwd|passphrase|secret|token|api[-_]?key|access[-_]?key|private[-_]?key|authorization)[\w-]*[\\"']*\s*[:=]\s*)(?!<secret>)(?:\\*"[^"]*"|'[^']*'|[^\s"',;&)]+)/gi,
    "$1<secret>",
  ],
  // Personal data
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "<email>"],
  [/(?<![\w-])\d(?:[ -]?\d){12,18}(?![\w-])/g, "<number>"], // credit cards and other long numbers
  [/\+\d[\d ()-]{7,}\d/g, "<phone>"],
];

export function redact(text: string): string {
  let result = text;
  for (const [pattern, replacement] of RULES) result = result.replace(pattern, replacement);
  return result.replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, (ip) => (isPrivateIp(ip) ? ip : "<ip>"));
}

// Addresses inside a company network are useful ("can't connect to 10.0.0.5")
// and don't identify a person. Public ones may belong to a customer.
function isPrivateIp(ip: string): boolean {
  return /^(?:10|127)\.|^192\.168\.|^172\.(?:1[6-9]|2\d|3[01])\.|^0\.0\.0\.0$/.test(ip);
}
