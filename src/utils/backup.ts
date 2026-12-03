export function computeSnapshotChecksum(payload: Record<string, unknown[]>): string {
  const canonical = JSON.stringify(
    Object.keys(payload)
      .sort()
      .reduce<Record<string, unknown[]>>((acc, key) => {
        acc[key] = payload[key];
        return acc;
      }, {})
  );
  // Deterministic 64-bit dual-FNV checksum safe in both browser and Node without async WebCrypto dependency
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i += 1) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `DARS2-${part1}${part2}-${canonical.length}`;
}

export function verifyBackupSnapshot(
  payload: Record<string, unknown[]> | undefined,
  expectedChecksum: string,
  expectedTotalRecords: number
): { valid: boolean; actualTotal: number; reason?: string } {
  if (!payload) {
    return { valid: false, actualTotal: 0, reason: 'Backup payload is missing.' };
  }
  const actualTotal = Object.values(payload).reduce(
    (sum, list) => sum + (Array.isArray(list) ? list.length : 0),
    0
  );
  if (actualTotal !== expectedTotalRecords) {
    return {
      valid: false,
      actualTotal,
      reason: `Record count mismatch: expected ${expectedTotalRecords}, got ${actualTotal}.`,
    };
  }
  const computed = computeSnapshotChecksum(payload);
  if (computed !== expectedChecksum) {
    return {
      valid: false,
      actualTotal,
      reason: `Checksum mismatch: expected ${expectedChecksum}, got ${computed}.`,
    };
  }
  return { valid: true, actualTotal };
}
