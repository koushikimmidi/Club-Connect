/** The club types used everywhere: officer sign-up, New Club form, club filters, admin approval. */
export const CLUB_CATEGORIES = ['Academic', 'Cultural', 'Technical', 'Social', 'Sports', 'Arts', 'Dance'] as const;
export type ClubCategory = (typeof CLUB_CATEGORIES)[number];

/** Maps older/free-typed values ("Tech", "Technology", "Culture club", ...) onto the standard list. */
export function normalizeClubCategory(value: string | undefined | null): string {
    const v = (value || '').trim().toLowerCase().replace(/\s*club$/, '');
    if (['tech', 'technology', 'technical'].includes(v)) return 'Technical';
    if (['culture', 'cultural'].includes(v)) return 'Cultural';
    if (['sport', 'sports'].includes(v)) return 'Sports';
    if (['art', 'arts'].includes(v)) return 'Arts';
    if (['dance', 'dancing'].includes(v)) return 'Dance';
    if (['academic', 'academics'].includes(v)) return 'Academic';
    if (['social'].includes(v)) return 'Social';
    return value ? value.trim() : 'General';
}
