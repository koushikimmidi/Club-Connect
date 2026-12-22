import { isYearlyCalendarEvent } from './eventUtils';
import { parseCalendarPages, rowsToSessions, splitClubs, to24h, PdfTextItem } from './calendarPdfParser';
import { guessEventType, duplicateKey, draftProblem, localDateTime } from './calendarImportHelpers';
import { EventType } from '../types';

/** Builds a page in the same shape as the real calendar: columns at fixed x, wrapped cells, clipped clubs. */
const t = (str: string, x: number, y: number, w = str.length * 3.8): PdfTextItem => ({ str, x, y, w });

const page1 = {
    items: [
        t('Activities Calendar 2026-27', 200, 40),
        t('Morning: 9:30 AM', 310, 60), t('-', 391, 60), t('12:30 PM', 397, 60),
        t('Afternoon: 1:30 PM', 310, 75), t('-', 399, 75), t('4:30 PM', 405, 75),
        t('Full Day: 9:30 AM', 310, 90), t('-', 391, 90), t('4:30 PM', 396, 90),
        // header (no club heading: it is cut off, like the sample)
        t('S. No.', -1, 120), t('Date', 85, 120), t('Day', 162, 120), t('Morning Session', 244, 120), t('Afternoon Session', 384, 120), t('Event Type', 510, 120),
        // row 1: two sessions, a wrapped club name
        t('1', 1, 146), t('27 June 2026', 63, 146), t('Saturday', 153, 146), t('Music Activity', 212, 146), t('Pen Panthers', 356, 146),
        t('Half Day / Half', 505, 140), t('Day', 526, 151), t('Saptaswa', 576, 140), t('a', 576, 151),
        // row 2: full day, split fragments, "(Tentative)" on a second line
        t('11 July 2026', 63, 176), t('Saturday', 153, 176), t('Chakravyuha 24', 212, 171, 63), t('-', 275, 171, 3), t('Hour Hackathon', 278, 171, 64), t('(', 344, 171, 3), t('Tentative)', 212, 182),
        t('Chakravyuha 24', 356, 176, 63), t('-', 419, 176, 3), t('Hour Hackathon', 422, 176, 64), t('Full Day', 518, 176), t('Chakravy', 576, 176),
        // row 3: date split over two lines and two clubs on two lines
        t('12 September', 63, 202), t('2026', 63, 213), t('Saturday', 153, 208), t('Algorithm Courtroom', 212, 208), t('Open mic', 356, 208),
        t('Half Day / Half', 505, 202), t('Day', 526, 213), t('Prachurya', 576, 202), t('Saptaswa', 576, 213),
        // row 4: no year, only an afternoon session, campus-wide
        t('24 December', 63, 240), t('Thursday', 153, 240), t('-', 220, 240), t('Pre-Christmas Celebrations', 356, 240), t('Half Day', 518, 240), t('-', 586, 240),
    ],
};

const page2 = {
    items: [
        t('No.', -1, 60), t('Date', 85, 60), t('Day', 162, 60), t('Morning Session', 244, 60), t('Afternoon Session', 384, 60), t('Event Type', 510, 60), t('Club', 590, 60),
        t('09 January 2027', 63, 86), t('Saturday', 153, 86), t('Neural Nexus', 212, 86), t('Alphabet Arjuna', 356, 86), t('Half Day / Half', 505, 80), t('Day', 526, 91), t('ReLU / Avinya', 576, 86),
        // "Club-wise" summary table with full names
        t('Club Name', 250, 300), t('Events Covered', 600, 300),
        t('Saptaswara', 12, 330), t('3', 744, 330),
        t('Chakravyuha', 12, 350), t('3', 744, 350),
        t('Prachurya', 12, 370), t('4', 744, 370),
        t('Remarks', 47, 420), t('Something else entirely', 60, 440),
    ],
};

describe('calendarPdfParser', () => {
    const cal = parseCalendarPages([page1, page2]);

    it('reads slot timings printed in the PDF', () => {
        expect(cal.slots.morning).toEqual(['09:30', '12:30']);
        expect(cal.slots.afternoon).toEqual(['13:30', '16:30']);
        expect(cal.slots.fullDay).toEqual(['09:30', '16:30']);
    });

    it('finds every dated row, filling in missing years and rolling over to the next year', () => {
        expect(cal.rows.map((r) => r.date)).toEqual(['2026-06-27', '2026-07-11', '2026-09-12', '2026-12-24', '2027-01-09']);
    });

    it('joins wrapped cells and split fragments', () => {
        const hack = cal.rows.find((r) => r.date === '2026-07-11')!;
        expect(hack.morning).toBe('Chakravyuha 24-Hour Hackathon (Tentative)');
        expect(hack.eventType).toBe('Full Day');
        const sep = cal.rows.find((r) => r.date === '2026-09-12')!;
        expect(sep.dateText).toBe('12 September 2026');
        expect(sep.clubText).toEqual(['Prachurya', 'Saptaswa']);
    });

    it('collects full club names from the summary table only', () => {
        expect(cal.clubNames).toEqual(['Saptaswara', 'Chakravyuha', 'Prachurya']);
    });

    it('turns rows into sessions with expanded club names', () => {
        const s = rowsToSessions(cal);
        const byTitle = (title: string) => s.find((x) => x.title === title)!;

        expect(byTitle('Music Activity')).toMatchObject({ slot: 'MORNING', start: '09:30', end: '12:30', clubLabel: 'Saptaswara' });
        expect(byTitle('Pen Panthers')).toMatchObject({ slot: 'AFTERNOON', clubLabel: 'Saptaswara', clubGuessed: true });
        expect(byTitle('Chakravyuha 24-Hour Hackathon')).toMatchObject({ slot: 'FULL_DAY', start: '09:30', end: '16:30', tentative: true, clubLabel: 'Chakravyuha' });
        expect(byTitle('Algorithm Courtroom').clubLabel).toBe('Prachurya');
        expect(byTitle('Open mic')).toMatchObject({ clubLabel: 'Saptaswara', clubGuessed: false });
        expect(byTitle('Pre-Christmas Celebrations')).toMatchObject({ slot: 'AFTERNOON', clubLabel: '' });
        expect(byTitle('Alphabet Arjuna').clubLabel).toBe('Avinya');
        expect(s).toHaveLength(8);
    });

    it('warns when there is no table', () => {
        const empty = parseCalendarPages([{ items: [t('Just a letter', 10, 10)] }]);
        expect(empty.rows).toHaveLength(0);
        expect(empty.warnings.length).toBeGreaterThan(0);
    });

    it('splits and expands club names', () => {
        expect(splitClubs(['ReLU / Ad'], ['ReLU', 'Advika'])).toEqual(['ReLU', 'Advika']);
        expect(splitClubs(['-'], ['ReLU'])).toEqual([]);
    });

    it('converts 12-hour times', () => {
        expect(to24h('9:00 AM')).toBe('09:00');
        expect(to24h('12:30 PM')).toBe('12:30');
        expect(to24h('4:40 pm')).toBe('16:40');
        expect(to24h('12:05 AM')).toBe('00:05');
        expect(to24h('nope')).toBeNull();
    });
});

describe('calendarImportService helpers', () => {
    it('guesses event types from titles', () => {
        expect(guessEventType('Hack X Amrita 3.0')).toBe(EventType.HACKATHON);
        expect(guessEventType('Workshop on Drone')).toBe(EventType.WORKSHOP);
        expect(guessEventType('IEEE Technical Expo')).toBe(EventType.SEMINAR);
        expect(guessEventType('DSA Escape Room')).toBe(EventType.COMPETITION);
        expect(guessEventType('Recruitment Drive')).toBe(EventType.MEETING);
        expect(guessEventType('Ethnic Day')).toBe(EventType.SOCIAL_GATHERING);
    });

    it('spots duplicates by name and day', () => {
        expect(duplicateKey('  Sports  Day ', localDateTime('2027-03-27', '09:00'))).toBe(duplicateKey('sports day', localDateTime('2027-03-27', '16:00')));
    });

    it('explains what a draft is missing', () => {
        const ok = { key: 'k', include: true, date: '2027-03-27', start: '09:00', end: '16:40', title: 'Sports Day', clubId: 'c1', clubName: 'X', type: EventType.COMPETITION, tentative: false, slotLabel: 'Full day' };
        expect(draftProblem(ok)).toBeNull();
        expect(draftProblem({ ...ok, clubId: '' })).toBe('Pick a club');
        expect(draftProblem({ ...ok, end: '08:00' })).toBe('End must be after start');
        expect(draftProblem({ ...ok, title: ' ' })).toBe('Add a title');
    });
});

describe('isYearlyCalendarEvent', () => {
    it('marks only events imported from the calendar PDF', () => {
        expect(isYearlyCalendarEvent({ scheduleSource: 'CALENDAR_PDF' })).toBe(true);
        expect(isYearlyCalendarEvent({ name: 'Club event' })).toBe(false);
        expect(isYearlyCalendarEvent(null)).toBe(false);
    });
});
