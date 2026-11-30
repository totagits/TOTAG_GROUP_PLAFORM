/** Historical seeds contain unverified identities and shared credentials.
 * They are intentionally unavailable in every environment in Codex Edition.
 * Synthetic fixtures belong to explicitly scoped test helpers, never app startup.
 */
export function rejectLegacySeed(): void {
  throw new Error('Legacy demonstration seeding is disabled in Codex Edition. Use isolated synthetic test fixtures.');
}
