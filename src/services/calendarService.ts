import { Event } from '../types';
import { isVenueUnconfirmed } from '../utils/eventUtils';

/**
 * Service for calendar integration (Google Calendar link, iCal/ICS download).
 * Works without any Google API or sign-in, so it costs nothing.
 */
export class CalendarService {
    private toIcsDate(date: Date): string {
        return date.toISOString().replace(/-|:|\.\d\d\d/g, '');
    }

    /** Escape text per RFC 5545 (backslash, semicolon, comma, newline). */
    private escapeIcs(text: string): string {
        return text
            .replace(/\\/g, '\\\\')
            .replace(/;/g, '\\;')
            .replace(/,/g, '\\,')
            .replace(/\r?\n/g, '\\n');
    }

    /**
     * Generate a Google Calendar add-event URL
     * @param event - The event object
     * @returns string - The Google Calendar URL
     */
    generateGoogleCalendarUrl(event: Event): string {
        const startTime = this.toIcsDate(event.startTime.toDate());
        const endTime = this.toIcsDate(event.endTime.toDate());

        const baseUrl = 'https://www.google.com/calendar/render?action=TEMPLATE';
        const params = new URLSearchParams({
            text: event.name,
            dates: `${startTime}/${endTime}`,
            details: event.description || '',
            location: isVenueUnconfirmed(event) ? '' : event.location || '',
            sf: 'true',
            output: 'xml',
        });

        return `${baseUrl}&${params.toString()}`;
    }

    /**
     * Generate an iCalendar (.ics) file content string
     * @param event - The event object
     * @returns string - The ICS file content
     */
    generateIcsContent(event: Event): string {
        const startTime = this.toIcsDate(event.startTime.toDate());
        const endTime = this.toIcsDate(event.endTime.toDate());
        const now = this.toIcsDate(new Date());

        return [
            'BEGIN:VCALENDAR',
            'VERSION:2.0',
            'PRODID:-//ClubConnect//University Club Management//EN',
            'BEGIN:VEVENT',
            `UID:${event.eventId}@clubconnect.edu`,
            `DTSTAMP:${now}`,
            `DTSTART:${startTime}`,
            `DTEND:${endTime}`,
            `SUMMARY:${this.escapeIcs(event.name)}`,
            `DESCRIPTION:${this.escapeIcs(event.description || '')}`,
            `LOCATION:${this.escapeIcs(isVenueUnconfirmed(event) ? '' : event.location || '')}`,
            'BEGIN:VALARM',
            'TRIGGER:-PT1H',
            'ACTION:DISPLAY',
            `DESCRIPTION:${this.escapeIcs(event.name)} starts in 1 hour`,
            'END:VALARM',
            'END:VEVENT',
            'END:VCALENDAR',
        ].join('\r\n');
    }

    /**
     * Download the ICS file for an event
     * @param event - The event object
     */
    downloadIcsFile(event: Event): void {
        const content = this.generateIcsContent(event);
        const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
        const url = window.URL.createObjectURL(blob);

        const link = document.createElement('a');
        link.href = url;
        link.setAttribute('download', `${event.name.replace(/[^a-zA-Z0-9-_]+/g, '_')}.ics`);
        document.body.appendChild(link);
        link.click();

        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);
    }
}

export const calendarService = new CalendarService();
