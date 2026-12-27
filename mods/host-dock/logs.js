const credentials = /pass(?:w(?:or)?d|phrase)|secret|token|(?:api|access|private)[ _-]?key|authorization|bearer|cookie|credential|session[ _-]?id|密码|密钥|令牌/i;
const credentialField = /\b(?:pass|pwd|auth|key|session)["']?\s*[:=]/i;
const opaque = /(?:[A-Za-z0-9_-]{32,}|eyJ[\w-]+\.[\w-]+\.|-----[A-Z ]+-----|ssh-(?:rsa|ed25519))/;

function scrub(raw) {
  // Drop, rather than partially disclose, suspicious or unusually large lines.
  if (raw.length > 2048) return "[Long line hidden]";
  const clean = raw
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]/g, "")
    .replace(/[\x00-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "");
  if (credentials.test(clean) || credentialField.test(clean) || opaque.test(clean)) return "[Sensitive line hidden]";
  const line = clean
    .replace(/\b[a-z][\w+.-]*:\/\/[^\s]+/gi, "[Link]")
    .replace(/[^\s@]+@[^\s@]+/g, "[Address]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[Address]")
    .replace(/(?:[\da-f]{0,4}:){2,7}[\da-f]{0,4}/gi, match =>
      match.includes("::") || match.split(":").length === 8 ? "[Address]" : match);
  return line.length <= 240 ? line : line.slice(0, 239).replace(/[\ud800-\udbff]$/, "") + "…";
}

export function logLines(result, kind) {
  // Docker emits the container's stderr separately. Never display diagnostics
  // from a failed command or journalctl's own stderr.
  const streams = kind === "container" ? [result.stdout, result.stderr] : [result.stdout];
  const lines = [];
  for (const output of streams) {
    if (!output) continue;
    const tail = output.slice(-65536).split("\n");
    if (output.length > 65536) tail.shift();
    if (tail[tail.length - 1] === "") tail.pop();
    lines.push(...tail.slice(-30));
  }
  return lines.slice(-30).map(scrub);
}
