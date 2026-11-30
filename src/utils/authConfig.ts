/// <reference types="vite/client" />
/**
 * Campus sign-up settings.
 *
 * VITE_ALLOWED_EMAIL_DOMAINS: comma-separated list, e.g. "youruniversity.edu,students.youruniversity.edu".
 * Leave empty to allow any email (useful for local development).
 *
 * VITE_REQUIRE_EMAIL_VERIFICATION: "true" (default) blocks the app until the user clicks the
 * link Firebase emails them. Set to "false" only for local development.
 */
const rawDomains = (import.meta.env.VITE_ALLOWED_EMAIL_DOMAINS as string | undefined) || '';

export const ALLOWED_EMAIL_DOMAINS: string[] = rawDomains
  .split(',')
  .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
  .filter(Boolean);

export const REQUIRE_EMAIL_VERIFICATION =
  (import.meta.env.VITE_REQUIRE_EMAIL_VERIFICATION as string | undefined) !== 'false';

export function isAllowedCampusEmail(email: string): boolean {
  if (ALLOWED_EMAIL_DOMAINS.length === 0) return true;
  const domain = email.trim().toLowerCase().split('@')[1] || '';
  return ALLOWED_EMAIL_DOMAINS.some((allowed) => domain === allowed || domain.endsWith(`.${allowed}`));
}

export function campusEmailHint(): string {
  if (ALLOWED_EMAIL_DOMAINS.length === 0) return '';
  return `Use your college email (${ALLOWED_EMAIL_DOMAINS.map((d) => '@' + d).join(' or ')}).`;
}
