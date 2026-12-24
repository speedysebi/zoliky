import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const MIN_LENGTH = 8;
const digest = value => createHash('sha256').update(value).digest();

export function resolveInviteCode(configured) {
  const code = (configured ?? '').trim();
  if (!code) return randomBytes(5).toString('hex');
  if (code.length < MIN_LENGTH) throw new Error(`INVITE_CODE must be at least ${MIN_LENGTH} characters`);
  return code;
}

export function matchesInviteCode(expected, provided) {
  if (typeof provided !== 'string') return false;
  return timingSafeEqual(digest(expected), digest(provided.trim()));
}
