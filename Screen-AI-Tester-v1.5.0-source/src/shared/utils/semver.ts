export interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return {
    major: Number.parseInt(match[1], 10),
    minor: Number.parseInt(match[2], 10),
    patch: Number.parseInt(match[3], 10),
  };
}

/**
 * Returns true if candidateVersion is strictly newer than currentVersion (SemVer major.minor.patch).
 */
export function isNewerVersion(candidateVersion: string, currentVersion: string): boolean {
  const candidate = parseSemver(candidateVersion);
  const current = parseSemver(currentVersion);
  if (!candidate || !current) return false;

  if (candidate.major !== current.major) return candidate.major > current.major;
  if (candidate.minor !== current.minor) return candidate.minor > current.minor;
  return candidate.patch > current.patch;
}

export function normalizeVersionTag(raw: string): string {
  const parsed = parseSemver(raw);
  if (!parsed) return raw.trim().replace(/^v/i, '');
  return `${parsed.major}.${parsed.minor}.${parsed.patch}`;
}
