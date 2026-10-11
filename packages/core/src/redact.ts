// Copied from Switchboard (Harris-py/switchboard), same author.
// Masks secrets before anything reaches a context pack, a delegated prompt, a checkpoint, the ledger, or the dashboard.
const M = '[REDACTED]';

const TOKEN_PATTERNS: RegExp[] = [
  /\bsk-ant-[A-Za-z0-9_-]{4,}/g,                                  // Anthropic
  /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}/g,                  // OpenAI
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{8,}/g,                // Stripe
  /\bAIza[0-9A-Za-z_-]{30,}/g,                                    // Google API key
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,                  // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,                               // AWS access key id
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,                             // Slack
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}/g, // JWT
];

const SENSITIVE = /(SECRET|TOKEN|PASSWORD|PASSWD|PASSPHRASE|API_?KEY|ACCESS_?KEY|PRIVATE_?KEY|CREDENTIAL|AUTH|SESSION_?KEY|CLIENT_?SECRET)/i;

export function redact(text: string): string {
  if (!text) return text;
  let s = text;
  // Private key blocks, whole.
  s = s.replace(/-----BEGIN ([A-Z ]*)PRIVATE KEY-----[\s\S]*?(?:-----END \1PRIVATE KEY-----|$)/g, (_m, kind) => `-----BEGIN ${kind}PRIVATE KEY-----\n${M}\n-----END ${kind}PRIVATE KEY-----`);
  // Bearer / basic auth headers.
  s = s.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, `$1 ${M}`);
  // Passwords in URLs: scheme://user:password@host
  s = s.replace(/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+):([^\s@/]+)@/gi, `$1:${M}@`);
  // .env-style KEY=value or KEY: value lines for sensitive names.
  s = s.replace(/^(\s*(?:export\s+)?)([A-Za-z_][A-Za-z0-9_]*)(\s*[=:]\s*)(.+)$/gm, (line, pre, key, sep, value) =>
    SENSITIVE.test(key) && !/^\s*$/.test(value) && !String(value).startsWith(M) && !/^(true|false|\d+)$/i.test(String(value).trim()) ? `${pre}${key}${sep}${M}` : line);
  // The same, mid-sentence: AWS_SECRET_ACCESS_KEY=... inside prose or command output.
  s = s.replace(/\b([A-Za-z_][A-Za-z0-9_]*)=("[^"\n]*"|'[^'\n]*'|[^\s"',;]+)/g, (m, key, value) =>
    SENSITIVE.test(key) && !/^(true|false|\d+)$/i.test(value) && value !== M ? `${key}=${M}` : m);
  for (const re of TOKEN_PATTERNS) s = s.replace(re, M);
  return s;
}

/** Redacts every string inside a JSON-able value (for API responses and the dashboard). */
export function redactDeep<T>(v: T): T {
  if (typeof v === 'string') return redact(v).replace(/\n\[REDACTED\]\n/g, ' [REDACTED] ') as T;
  if (Array.isArray(v)) return v.map(redactDeep) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redactDeep(x)])) as T;
  return v;
}
