import { Event, EventStatus } from '../types';
import { CAMPUS_CLUB_ID } from './calendarImportHelpers';

/**
 * Safely converts Firestore Timestamp, Date, or timestamp string/number to milliseconds.
 */
export const toMs = (ts: any): number => {
  if (!ts) return 0;
  if (typeof ts.toMillis === 'function') {
    return ts.toMillis();
  }
  if (typeof ts.toDate === 'function') {
    return ts.toDate().getTime();
  }
  if (ts instanceof Date) {
    return ts.getTime();
  }
  if (typeof ts === 'number') {
    return ts;
  }
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return isNaN(parsed) ? 0 : parsed;
  }
  return 0;
};

/**
 * Returns true if an event has started (current time >= startTime) or is marked as COMPLETED.
 */
export const isEventStarted = (event: Partial<Event> | null | undefined): boolean => {
  if (!event) return false;
  if (event.status === EventStatus.COMPLETED) return true;
  const startMs = toMs(event.startTime);
  if (startMs === 0) return false;
  return Date.now() >= startMs;
};

/**
 * Returns true if an event has ended or is marked as COMPLETED.
 * If endTime is provided, checks against endTime.
 * Otherwise checks against startTime.
 */
export const isEventCompleted = (event: Partial<Event> | null | undefined): boolean => {
  if (!event) return false;
  if (event.status === EventStatus.COMPLETED) return true;
  const endMs = toMs(event.endTime);
  if (endMs > 0) {
    return Date.now() >= endMs;
  }
  const startMs = toMs(event.startTime);
  if (startMs > 0) {
    // Default event duration of 3 hours if endTime is not set
    return Date.now() >= (startMs + 3 * 3600 * 1000);
  }
  return false;
};

/**
 * Returns true if registration should be automatically closed for an event:
 * - Event has started or completed
 * - Event is cancelled
 * - Registration deadline has passed
 */
export const isRegistrationClosed = (event: Partial<Event> | null | undefined): boolean => {
  if (!event) return true;
  if (event.status === EventStatus.CANCELLED) return true;
  if (isEventStarted(event)) return true;
  if (event.registrationDeadline) {
    const deadlineMs = toMs(event.registrationDeadline);
    if (deadlineMs > 0 && Date.now() >= deadlineMs) {
      return true;
    }
  }
  return false;
};

/**
 * What to show as an event's venue, respecting admin approval:
 *   PENDING  → "Seminar Hall A (awaiting admin confirmation)"
 *   REJECTED → "Venue request declined, new venue to be announced"
 *   APPROVED / no booking → the venue or location text
 */
/**
 * Events whose venue request is still waiting for an admin (filled by usePendingVenues, from the bookings list).
 * Covers events whose own venueStatus was never set (older forms set the location directly).
 */
export const pendingVenueEventIds = new Set<string>();

/** True when the venue isn't confirmed yet: a request is waiting for the admin, or it was declined. */
export const isVenueUnconfirmed = (event: Partial<Event> | null | undefined): boolean => {
  if (!event) return true;
  const status = (event as any).venueStatus as string | undefined;
  if (status === 'APPROVED') return false;
  if (status === 'PENDING' || status === 'REJECTED') return true;
  return !!event.eventId && pendingVenueEventIds.has(event.eventId);
};

/**
 * The venue to show. Students only see it once an admin approved the booking ("Not yet decided" until then);
 * club staff (`staff: true`) also see which venue was requested.
 */
export const venueLabel = (event: Partial<Event> | null | undefined, fallback = 'Not yet decided', opts: { staff?: boolean } = {}): string => {
  if (!event) return fallback;
  const status = (event as any).venueStatus as string | undefined;
  const requested = ((event as any).requestedVenueName as string | undefined) || '';
  if (isVenueUnconfirmed(event)) {
    if (!opts.staff) return 'Not yet decided';
    if (status === 'REJECTED') return 'Venue request declined: request another venue';
    return `${requested || event.location || 'Venue'} (waiting for admin approval)`;
  }
  return event.location || fallback;
};

/** The club's logo URL, ignoring the old placeholder image. */
export function clubLogo(club?: { logo?: string; photoUrl?: string } | null): string | undefined {
  const url = club?.logo || club?.photoUrl;
  if (!url) return undefined;
  let host = '';
  try { host = new URL(url).hostname; } catch { return url; } // relative or data URLs are fine as they are
  return host === 'via.placeholder.com' ? undefined : url;
}

/**
 * Events the admin added from the yearly activities calendar PDF. They appear in the Event calendar,
 * not in the Upcoming / Ongoing / Completed lists or dashboard suggestions (those stay for club-created events).
 */
export const isYearlyCalendarEvent = (event: Partial<Event> | null | undefined): boolean =>
  (event as any)?.scheduleSource === 'CALENDAR_PDF';

/**
 * Events run by Student Affairs (the admin) rather than by a club, such as Yoga Day. There is no club to join:
 * every student can register, and only admins manage them.
 */
export const isCampusEvent = (event: Partial<Event> | null | undefined): boolean => event?.clubId === CAMPUS_CLUB_ID;
