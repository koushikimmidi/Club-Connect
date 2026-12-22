/**
 * Reads a campus activities calendar (a table with Date / Day / Morning Session / Afternoon Session /
 * Event Type / Club columns) from the text of a PDF and turns it into a list of sessions.
 *
 * It works on positioned text (what pdf.js gives) so it copes with cells that wrap over several lines,
 * words split into fragments, dates without a year and clipped club names. Nothing here touches the
 * database: the admin reviews the result before anything is saved.
 */

/** One piece of text on a page. y grows downwards (top of the page is 0). */
export interface PdfTextItem {
    str: string;
    x: number;
    y: number;
    w: number;
}

export interface PdfPageText {
    items: PdfTextItem[];
}

export interface SlotTimes {
    morning: [string, string];
    afternoon: [string, string];
    fullDay: [string, string];
}

export interface ParsedCalendarRow {
    /** yyyy-mm-dd (local date). */
    date: string;
    dateText: string;
    weekday: string;
    morning: string;
    afternoon: string;
    eventType: string;
    /** Club text as printed, one entry per fragment (may be clipped, e.g. "Saptaswa"). */
    clubText: string[];
}

export interface ParsedCalendar {
    title: string;
    slots: SlotTimes;
    rows: ParsedCalendarRow[];
    /** Full club names listed anywhere else in the document (e.g. a "Club-wise Event Coverage" table). */
    clubNames: string[];
    warnings: string[];
}

export const DEFAULT_SLOTS: SlotTimes = {
    morning: ['09:00', '12:30'],
    afternoon: ['13:00', '16:40'],
    fullDay: ['09:00', '16:40'],
};

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

type Col = 'sno' | 'date' | 'day' | 'morning' | 'afternoon' | 'type' | 'club';

interface Phrase {
    text: string;
    x: number;
    right: number;
    y: number;
    page: number;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();

/** Joins the fragments on one line into phrases; a wide gap starts a new phrase (a new cell). */
function toPhrases(page: PdfPageText, pageIndex: number): Phrase[] {
    const items = page.items.filter((i) => i.str.trim() !== '').slice().sort((a, b) => a.y - b.y || a.x - b.x);
    const lines: PdfTextItem[][] = [];
    for (const it of items) {
        const line = lines.find((l) => Math.abs(l[0].y - it.y) <= 2.5);
        if (line) line.push(it); else lines.push([it]);
    }
    const out: Phrase[] = [];
    for (const line of lines) {
        line.sort((a, b) => a.x - b.x);
        let cur: Phrase | null = null;
        for (const it of line) {
            const gap = cur ? it.x - cur.right : Infinity;
            if (cur && gap < 9) {
                // Touching fragments ("D" "-" "DSA") join without a space; small gaps are word spaces.
                const glue = gap > 1.2 && !/[-/(]$/.test(cur.text) && !/^[-)/]/.test(it.str) ? ' ' : '';
                cur.text += glue + it.str;
                cur.right = it.x + it.w;
            } else {
                if (cur) out.push(cur);
                cur = { text: it.str, x: it.x, right: it.x + it.w, y: it.y, page: pageIndex };
            }
        }
        if (cur) out.push(cur);
    }
    return out.map((p) => ({ ...p, text: norm(p.text) })).filter((p) => p.text);
}

function headerColumn(text: string): Col | null {
    const t = text.toLowerCase();
    if (/^(s\.?\s*no\.?|no\.?|sl\.?\s*no\.?|#)$/.test(t)) return 'sno';
    if (t === 'date') return 'date';
    if (t === 'day') return 'day';
    if (t.includes('morning')) return 'morning';
    if (t.includes('afternoon') || t.includes('evening')) return 'afternoon';
    if (t.includes('type')) return 'type';
    if (t.includes('club') || t.includes('organis') || t.includes('organiz')) return 'club';
    return null;
}

const START_DATE = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,})\.?(?:[\s,-]+(\d{4}))?$/;
const START_DATE_US = /^([A-Za-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?$/;

function monthIndex(word: string): number {
    const w = word.toLowerCase();
    return MONTHS.findIndex((m) => m.startsWith(w.slice(0, 3)));
}

function parseDateText(text: string): { day: number; month: number; year?: number } | null {
    const t = norm(text);
    let m = t.match(START_DATE);
    if (m) {
        const month = monthIndex(m[2]);
        if (month >= 0) return { day: +m[1], month, year: m[3] ? +m[3] : undefined };
    }
    m = t.match(START_DATE_US);
    if (m) {
        const month = monthIndex(m[1]);
        if (month >= 0) return { day: +m[2], month, year: m[3] ? +m[3] : undefined };
    }
    return null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

/** "9:00 AM" → "09:00". */
export function to24h(t: string): string | null {
    const m = t.trim().match(/^(\d{1,2})[:.](\d{2})\s*([AaPp])\.?[Mm]\.?$/) || t.trim().match(/^(\d{1,2})[:.](\d{2})$/);
    if (!m) return null;
    let h = +m[1];
    const min = +m[2];
    const ap = m[3]?.toLowerCase();
    if (ap === 'p' && h < 12) h += 12;
    if (ap === 'a' && h === 12) h = 0;
    if (h > 23 || min > 59) return null;
    return `${pad(h)}:${pad(min)}`;
}

function readSlots(allText: string): SlotTimes {
    const slots: SlotTimes = { morning: [...DEFAULT_SLOTS.morning], afternoon: [...DEFAULT_SLOTS.afternoon], fullDay: [...DEFAULT_SLOTS.fullDay] };
    const grab = (label: RegExp): [string, string] | null => {
        const m = allText.match(new RegExp(label.source + String.raw`\s*:?\s*(\d{1,2}[:.]\d{2}\s*[AaPp]\.?[Mm]\.?)\s*[-–to]+\s*(\d{1,2}[:.]\d{2}\s*[AaPp]\.?[Mm]\.?)`, 'i'));
        if (!m) return null;
        const a = to24h(m[1]);
        const b = to24h(m[2]);
        return a && b ? [a, b] : null;
    };
    slots.morning = grab(/Morning/) || slots.morning;
    slots.afternoon = grab(/Afternoon/) || slots.afternoon;
    slots.fullDay = grab(/Full\s*Day/) || slots.fullDay;
    return slots;
}

/** Groups left edges into columns: edges closer than `gap` belong to the same column. */
function clusterEdges(xs: number[], gap = 22): number[][] {
    const sorted = [...xs].sort((a, b) => a - b);
    const groups: number[][] = [];
    for (const x of sorted) {
        const g = groups[groups.length - 1];
        if (g && x - g[g.length - 1] <= gap) g.push(x); else groups.push([x]);
    }
    return groups;
}

export function parseCalendarPages(pages: PdfPageText[], opts: { fallbackYear?: number } = {}): ParsedCalendar {
    const warnings: string[] = [];
    const phrases = pages.flatMap((p, i) => toPhrases(p, i));
    const allText = phrases.map((p) => p.text).join('\n');
    const slots = readSlots(allText);

    // Title: the longest line that mentions "calendar", else the first line.
    const titleLine = phrases.find((p) => /calendar/i.test(p.text) && p.text.length > 12 && p.text.length < 90);
    const title = titleLine ? titleLine.text.replace(/\s*-\s*$/, '') : 'Activities calendar';

    // Academic year from the title ("2026-27"), used for dates printed without a year.
    const yearMatch = allText.match(/\b(20\d{2})\s*[-–/]\s*(?:20)?(\d{2})\b/);
    let lastYear = yearMatch ? +yearMatch[1] : (opts.fallbackYear ?? new Date().getFullYear());
    let lastMonth = -1;

    const rows: ParsedCalendarRow[] = [];

    for (let pg = 0; pg < pages.length; pg++) {
        const pagePhrases = phrases.filter((p) => p.page === pg);
        // Header lines: a line that has both a "Date" cell and a session/type cell.
        const byLine = new Map<number, Phrase[]>();
        for (const p of pagePhrases) {
            const key = [...byLine.keys()].find((k) => Math.abs(k - p.y) <= 3);
            if (key !== undefined) byLine.get(key)!.push(p); else byLine.set(p.y, [p]);
        }
        const headers = [...byLine.entries()]
            .map(([y, ps]) => ({ y, cols: ps.map((p) => ({ col: headerColumn(p.text), centre: (p.x + p.right) / 2, x: p.x })).filter((c) => c.col) as { col: Col; centre: number; x: number }[] }))
            .filter((h) => h.cols.some((c) => c.col === 'date') && h.cols.some((c) => c.col === 'morning' || c.col === 'afternoon' || c.col === 'type'))
            .sort((a, b) => a.y - b.y);
        if (!headers.length) continue;

        headers.forEach((header, hi) => {
            const top = header.y + 4;
            const bottom = hi + 1 < headers.length ? headers[hi + 1].y - 4 : Infinity;
            const body = pagePhrases.filter((p) => p.y > top && p.y < bottom);
            const hcols = header.cols.slice().sort((a, b) => a.centre - b.centre);

            // Column of a phrase: cluster the left edges of everything in the table, then give each
            // cluster to the first header whose centre lies to the right of it.
            const firstLeft = Math.min(...hcols.map((c) => c.x)) - 40;
            const edges = body.filter((p) => p.x >= firstLeft).map((p) => p.x);
            const clusters = clusterEdges(edges);
            const colOf = (p: Phrase): Col | null => {
                if (p.x < firstLeft) return null;
                const cluster = clusters.find((g) => p.x >= g[0] - 0.5 && p.x <= g[g.length - 1] + 0.5);
                const left = cluster ? cluster[0] : p.x;
                const h = hcols.find((c) => c.centre > left - 6);
                if (h) return h.col;
                // Right of the last header (e.g. a club column whose heading was cut off).
                return hcols.some((c) => c.col === 'club') ? 'club' : 'club';
            };

            const tagged = body.map((p) => ({ p, col: colOf(p) })).filter((t) => t.col && t.col !== 'sno') as { p: Phrase; col: Col }[];

            // Rows are anchored on date cells; a following "2026" line belongs to the same cell.
            const anchors: { lines: Phrase[]; text: string }[] = [];
            for (const t of tagged.filter((t) => t.col === 'date').sort((a, b) => a.p.y - b.p.y)) {
                const prev = anchors[anchors.length - 1];
                const startsDate = !!parseDateText(t.p.text) || /^\d{1,2}(st|nd|rd|th)?\s+[A-Za-z]/.test(t.p.text);
                if (!startsDate && prev && t.p.y - prev.lines[prev.lines.length - 1].y < 16) {
                    prev.lines.push(t.p);
                    prev.text = norm(prev.text + ' ' + t.p.text);
                } else if (startsDate) {
                    anchors.push({ lines: [t.p], text: t.p.text });
                }
            }
            const centres = anchors.map((a) => a.lines.reduce((s, l) => s + l.y, 0) / a.lines.length);
            // Half the distance to the neighbouring rows, capped, is how far a row's cells may spread.
            const reach = centres.map((c, i) => {
                const gaps = [i > 0 ? c - centres[i - 1] : Infinity, i + 1 < centres.length ? centres[i + 1] - c : Infinity];
                return Math.min(22, Math.min(...gaps) / 2 + 1);
            });

            const cells = anchors.map(() => ({} as Record<Col, Phrase[]>));
            for (const t of tagged) {
                if (t.col === 'date') continue;
                let best = -1;
                let bestD = Infinity;
                centres.forEach((c, i) => {
                    const d = Math.abs(t.p.y - c);
                    if (d < bestD) { bestD = d; best = i; }
                });
                if (best < 0 || bestD > reach[best]) continue;
                (cells[best][t.col] ||= []).push(t.p);
            }

            anchors.forEach((a, i) => {
                const parsed = parseDateText(a.text);
                if (!parsed) { warnings.push(`Couldn't read the date "${a.text}".`); return; }
                const c = cells[i];
                const join = (ps?: Phrase[]) => norm((ps || []).sort((x, y) => x.y - y.y || x.x - y.x).map((p) => p.text).join(' '));
                const weekday = join(c.day);

                // Year: printed, else continue from the previous row (rolling over at the new year),
                // checked against the printed weekday when there is one.
                let year = parsed.year;
                if (!year) {
                    const candidates = [lastYear, lastYear + 1, lastYear - 1];
                    const wd = WEEKDAYS.findIndex((w) => weekday.toLowerCase().startsWith(w.slice(0, 3)));
                    year = candidates.find((y) => wd >= 0 && new Date(y, parsed.month, parsed.day).getDay() === wd)
                        ?? (lastMonth > parsed.month ? lastYear + 1 : lastYear);
                }
                lastYear = year;
                lastMonth = parsed.month;
                const d = new Date(year, parsed.month, parsed.day);
                if (d.getMonth() !== parsed.month) { warnings.push(`"${a.text}" is not a real date.`); return; }

                rows.push({
                    date: ymd(year, parsed.month, parsed.day),
                    dateText: a.text,
                    weekday,
                    morning: join(c.morning),
                    afternoon: join(c.afternoon),
                    eventType: join(c.type),
                    clubText: (c.club || []).sort((x, y) => x.y - y.y || x.x - y.x).map((p) => p.text),
                });
            });
        });
    }

    // Full club names from a "Club Name | Events covered" table: a name with a count on the same line.
    const clubNames: string[] = [];
    const listStart = phrases.findIndex((p) => /^club[\s-]*(name|wise)/i.test(p.text));
    if (listStart >= 0) {
        const after = phrases.slice(listStart + 1);
        const stop = after.findIndex((p) => /^remarks?\b|^notes?\b/i.test(p.text));
        const zone = stop >= 0 ? after.slice(0, stop) : after;
        for (const p of zone) {
            if (!/[A-Za-z]{3,}/.test(p.text) || p.text.length > 40 || /club|event|prepared by|calendar|page/i.test(p.text.replace(/robotics club/i, ''))) continue;
            const hasCount = zone.some((q) => q !== p && q.page === p.page && Math.abs(q.y - p.y) < 4 && /^\d{1,3}$/.test(q.text) && q.x > p.x);
            if (hasCount) clubNames.push(p.text);
        }
    }

    if (!rows.length) warnings.push('No dated rows were found. The PDF needs a table with a "Date" column and session columns.');
    rows.sort((a, b) => a.date.localeCompare(b.date));
    return { title, slots, rows, clubNames: [...new Set(clubNames)], warnings };
}

// ───────────────────────────── turning rows into sessions ─────────────────────────────

export type SessionSlot = 'MORNING' | 'AFTERNOON' | 'FULL_DAY';

export interface CalendarSession {
    key: string;
    date: string;
    slot: SessionSlot;
    start: string;
    end: string;
    title: string;
    tentative: boolean;
    /** Club as printed (expanded to a full name when possible). Empty for campus-wide items. */
    clubLabel: string;
    /** True when the PDF didn't name a separate club for this session and the row's first club was used. */
    clubGuessed: boolean;
}

const EMPTY = /^[-–—]*$|^n\/?a$|^nil$|^none$/i;

/** Strips "(Tentative)" and similar notes from a title. */
function cleanTitle(t: string): { title: string; tentative: boolean } {
    const tentative = /\(?\s*tentative\s*\)?/i.test(t);
    const title = norm(t.replace(/\(\s*tentative\s*\)?|\btentative\b/gi, '').replace(/\(\s*\)/g, '').replace(/[\s(]+$/, ''));
    return { title, tentative };
}

/**
 * Splits the club cell into one name per club ("ReLU / Advika", or one per line), joining short
 * wrapped pieces back on, and expands clipped names ("Saptaswa" → "Saptaswara") from `known`.
 */
export function splitClubs(parts: string[], known: string[]): string[] {
    // First re-join a line that is only a wrapped tail ("Saptaswa" + "a"), then split on "/".
    const lines: string[] = [];
    for (const raw of parts.map(norm)) {
        if (lines.length && raw.length <= 2 && !/\/\s*$/.test(lines[lines.length - 1]) && !EMPTY.test(raw)) lines[lines.length - 1] += raw;
        else lines.push(raw);
    }
    return lines
        .flatMap((l) => l.split('/'))
        .map(norm)
        .filter((m) => m && !EMPTY.test(m))
        .map((m) => expandClub(m, known))
        .filter((m) => m.length >= 2);
}

export function expandClub(fragment: string, known: string[]): string {
    const f = fragment.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (f.length < 2) return fragment;
    // A very short clipped name ("Ad") is only expanded when exactly one club starts with it.
    if (f.length < 4) {
        const starts = known.filter((k) => k.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(f));
        return starts.length === 1 ? starts[0] : fragment;
    }
    const hit = known.find((k) => {
        const kk = k.toLowerCase().replace(/[^a-z0-9]/g, '');
        return kk === f || (f.length >= 4 && (kk.startsWith(f) || f.startsWith(kk)));
    });
    // A clipped fragment with an extra wrapped letter ("Saptaswaa") still starts like the full name.
    if (!hit && f.length >= 5) {
        const near = known.find((k) => k.toLowerCase().replace(/[^a-z0-9]/g, '').startsWith(f.slice(0, f.length - 1)));
        if (near) return near;
    }
    return hit || fragment;
}

export function rowsToSessions(cal: ParsedCalendar, knownClubs: string[] = []): CalendarSession[] {
    const known = [...new Set([...cal.clubNames, ...knownClubs])];
    const out: CalendarSession[] = [];
    for (const r of cal.rows) {
        const m = EMPTY.test(r.morning) ? '' : r.morning;
        const a = EMPTY.test(r.afternoon) ? '' : r.afternoon;
        const clubs = splitClubs(r.clubText, known);
        const fullDay = /full/i.test(r.eventType) && !/half/i.test(r.eventType);
        const mt = cleanTitle(m);
        const at = cleanTitle(a);
        const same = !!m && !!a && (mt.title.toLowerCase() === at.title.toLowerCase()
            || at.title.toLowerCase().startsWith(mt.title.toLowerCase()) || mt.title.toLowerCase().startsWith(at.title.toLowerCase()));

        const push = (slot: SessionSlot, t: { title: string; tentative: boolean }, club: string, clubGuessed = false) => {
            const [start, end] = slot === 'MORNING' ? cal.slots.morning : slot === 'AFTERNOON' ? cal.slots.afternoon : cal.slots.fullDay;
            if (!t.title) return;
            out.push({ key: `${r.date}|${slot}|${t.title}`, date: r.date, slot, start, end, title: t.title, tentative: t.tentative, clubLabel: club, clubGuessed });
        };

        if (same || (fullDay && (!m || !a))) {
            const t = mt.title.length >= at.title.length ? mt : at;
            push('FULL_DAY', { title: t.title, tentative: mt.tentative || at.tentative }, clubs.join(' / '));
        } else {
            if (m) push('MORNING', mt, clubs[0] || '');
            if (a) push('AFTERNOON', at, (m ? clubs[1] : clubs[0]) || clubs[0] || '', !!m && !clubs[1] && !!clubs[0]);
        }
    }
    return out;
}
