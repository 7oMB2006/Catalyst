export function redactCredentialPatterns(value: string, replacement: string): string {
  return value
    .replace(/\b(?:sk-|ghp_|github_pat_)[A-Za-z0-9_-]+/g, replacement)
    .replace(/\b(?:x-)?authorization\b\s*[:=]\s*(?:bearer|basic)\s+[^\s,;]+/gi, replacement)
    .replace(/\b(?:x-api-key|x-auth-token|x-access-token|api-key|sessdata|bili_jct|authorization|cookie)\b\s*[:=]\s*[^\s,;]+/gi, replacement);
}
