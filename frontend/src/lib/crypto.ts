import type { AuditEvent } from '../types';

export async function sha256Hex(input: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function canonicalAuditPayload(ev: Omit<AuditEvent, 'hash' | 'status'>): string {
  return `${ev.seq}|${ev.id}|${ev.type}|${ev.actor}|${ev.subjectId ?? ''}|${ev.ts}|${ev.summary}|${ev.prevHash}`;
}

export const GENESIS_HASH = '0000000000000000000000000000000000000000000000000000000000000000';

export async function buildVerifiedChain(
  rawEvents: Omit<AuditEvent, 'prevHash' | 'hash' | 'status'>[]
): Promise<AuditEvent[]> {
  let prev = GENESIS_HASH;
  const out: AuditEvent[] = [];
  for (const raw of rawEvents) {
    const base = { ...raw, prevHash: prev };
    const hash = await sha256Hex(canonicalAuditPayload(base));
    out.push({ ...base, hash, status: 'unverified' });
    prev = hash;
  }
  return out;
}

export async function verifyAuditChain(events: AuditEvent[]): Promise<{
  valid: boolean;
  checkedCount: number;
  brokenAtSeq: number | null;
  results: Record<string, 'valid' | 'tampered'>;
}> {
  const results: Record<string, 'valid' | 'tampered'> = {};
  let prev = GENESIS_HASH;
  let brokenAtSeq: number | null = null;

  for (const ev of events) {
    const expected = await sha256Hex(
      canonicalAuditPayload({
        seq: ev.seq,
        id: ev.id,
        type: ev.type,
        actor: ev.actor,
        summary: ev.summary,
        subjectId: ev.subjectId,
        ts: ev.ts,
        prevHash: ev.prevHash,
      })
    );
    const linkOk = ev.prevHash === prev && ev.hash === expected;
    if (linkOk && brokenAtSeq === null) {
      results[ev.id] = 'valid';
    } else {
      if (brokenAtSeq === null) brokenAtSeq = ev.seq;
      results[ev.id] = 'tampered';
    }
    prev = ev.hash;
  }

  return {
    valid: brokenAtSeq === null,
    checkedCount: events.length,
    brokenAtSeq,
    results,
  };
}
