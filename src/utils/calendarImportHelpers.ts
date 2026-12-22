import { EventType } from '../types';

/** Club id used for campus-wide items (celebrations etc.) that no single club runs. */
export const CAMPUS_CLUB_ID = 'campus';
export const CAMPUS_CLUB_NAME = 'Student Affairs';

/** A best guess at the event type from its title; the admin can change it. */
export function guessEventType(title: string): EventType {
    const t = title.toLowerCase();
    if (/hack|code ?sprint|codeathon|ideathon/.test(t)) return EventType.HACKATHON;
    if (/workshop|training|hands-on|practicum|bootcamp|session/.test(t)) return EventType.WORKSHOP;
    if (/seminar|talk|lecture|expo|demonstration|webinar|conference|symposium/.test(t)) return EventType.SEMINAR;
    if (/competition|contest|arena|courtroom|quiz|challenge|escape room|olympiad|sports|tournament|race/.test(t)) return EventType.COMPETITION;
    if (/recruitment|meeting|orientation|induction|drive/.test(t)) return EventType.MEETING;
    return EventType.SOCIAL_GATHERING;
}

export interface CalendarImportDraft {
    key: string;
    include: boolean;
    /** yyyy-mm-dd */
    date: string;
    /** HH:mm */
    start: string;
    end: string;
    title: string;
    clubId: string;
    clubName: string;
    type: EventType;
    tentative: boolean;
    slotLabel: string;
    /** Club name as printed in the PDF (after expanding clipped names). */
    pdfClub?: string;
    /** The PDF didn't print a separate club for this session; the row's club was used. */
    clubCheck?: boolean;
}

/** Local date + time → Date. */
export function localDateTime(date: string, time: string): Date {
    const [y, m, d] = date.split('-').map(Number);
    const [hh, mm] = time.split(':').map(Number);
    return new Date(y, m - 1, d, hh || 0, mm || 0, 0, 0);
}

/** Key used to spot an event that is already in the calendar (same name on the same day). */
export function duplicateKey(name: string, start: Date): string {
    const d = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
    return `${name.trim().toLowerCase().replace(/\s+/g, ' ')}|${d}`;
}

export function draftProblem(d: CalendarImportDraft): string | null {
    if (!d.title.trim()) return 'Add a title';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return 'Pick a date';
    if (!/^\d{2}:\d{2}$/.test(d.start) || !/^\d{2}:\d{2}$/.test(d.end)) return 'Set the times';
    if (localDateTime(d.date, d.end) <= localDateTime(d.date, d.start)) return 'End must be after start';
    if (!d.clubId || !d.clubName.trim()) return 'Pick a club';
    return null;
}

