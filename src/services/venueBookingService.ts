import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { Booking, BookingStatus, NotificationType, UserRole, Venue } from '../types';
import { bookingRepository } from '../repositories/bookingRepository';
import { venueRepository } from '../repositories/venueRepository';
import { userRepository } from '../repositories/userRepository';
import { conflictDetectionService } from './conflictDetectionService';
import { notificationService } from './notificationService';
import { audit } from '../repositories/auditRepository';
import { catalogService } from './catalogService';

/**
 * Venue booking with admin approval.
 *
 *  Officer requests a venue → booking is PENDING (blocks the slot for others) →
 *  admin approves (CONFIRMED) or rejects (REJECTED). Conflicts are detected up front, and
 *  the officer is shown free alternative venues and time slots instead of a dead end.
 *  When an admin approves a booking, anyone else who requested an overlapping slot is
 *  alerted straight away so they can pick an alternative.
 */

export interface Alternatives {
  venues: Venue[];
  slots: { startTime: Date; endTime: Date }[];
}

export class VenueConflictError extends Error {
  constructor(
    message: string,
    public readonly conflicts: Booking[],
    public readonly alternatives: Alternatives
  ) {
    super(message);
    this.name = 'VenueConflictError';
  }
}

export interface AvailabilityResult {
  available: boolean;
  venue: Venue | null;
  conflicts: Booking[];
  alternatives: Alternatives;
  capacityWarning?: string;
}

const fmt = (d: Date) => d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const WORKER_URL = (import.meta.env.VITE_WORKER_URL as string | undefined)?.replace(/\/$/, '');

/** 30-minute slots covered by [start, end). Used as lock document IDs: `${venueId}_${slot}`. */
export const SLOT_MS = 30 * 60 * 1000;
export function slotKeys(venueId: string, start: Date, end: Date): string[] {
  const first = Math.floor(start.getTime() / SLOT_MS);
  const last = Math.ceil(end.getTime() / SLOT_MS) - 1;
  const keys: string[] = [];
  for (let s = first; s <= last; s++) keys.push(`${venueId}_${s}`);
  return keys;
}
const MAX_BOOKING_MS = 2 * 24 * 3600 * 1000;

/** Ask the Worker to email the requester about an admin decision (no-op if email isn't set up). */
async function emailBookingDecision(bookingId: string): Promise<void> {
  if (!WORKER_URL || !auth.currentUser) return;
  try {
    const token = await auth.currentUser.getIdToken();
    await fetch(`${WORKER_URL}/bookings/notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ bookingId }),
    });
  } catch (e) {
    console.warn('Booking email not sent:', e);
  }
}

/** After an admin approves an event's venue: the club manager and registered students get the venue. */
async function notifyVenueConfirmed(booking: Booking, venueName: string, start: Date, skipUserId: string) {
  const eventId = booking.eventId!;
  const [eventSnap, regs] = await Promise.all([
    getDoc(doc(db, 'events', eventId)),
    getDocs(query(collection(db, 'eventRegistrations'), where('eventId', '==', eventId), limit(1000))),
  ]);
  const ev = eventSnap.exists() ? (eventSnap.data() as any) : {};
  const clubSnap = ev.clubId ? await getDoc(doc(db, 'clubs', ev.clubId)) : null;
  const managerId = (clubSnap?.data() as any)?.managerId as string | undefined;
  const name = ev.name || (booking as any).title || 'Your event';
  const when = fmt(start);
  const recipients = new Map<string, string>(); // userId -> message
  if (managerId && managerId !== skipUserId) recipients.set(managerId, `The admin approved ${venueName} for "${name}" (${when}). Registered students have been told.`);
  regs.docs.forEach((d) => {
    const r = d.data() as any;
    if (r.studentId && ['CONFIRMED', 'WAITLISTED'].includes(r.status) && !recipients.has(r.studentId)) {
      recipients.set(r.studentId, `"${name}" will be held at ${venueName} (${when}).`);
    }
  });
  const list = Array.from(recipients.entries());
  for (let i = 0; i < list.length; i += 450) {
    const batch = writeBatch(db);
    list.slice(i, i + 450).forEach(([userId, message]) => batch.set(doc(collection(db, 'notifications')), {
      userId, type: NotificationType.EVENT_UPDATED, title: `Venue confirmed: ${name}`, message,
      data: { link: `/events/${eventId}`, eventId, ...(ev.clubId ? { clubId: ev.clubId } : {}) },
      isRead: false, createdAt: Timestamp.now(), retryCount: 0,
    }));
    await batch.commit();
  }
}

async function notifyAdmins(title: string, message: string, data: Record<string, string>) {
  try {
    const admins = await userRepository.getUsersByRole(UserRole.ADMINISTRATOR);
    await Promise.all(
      admins.slice(0, 20).map((a) =>
        notificationService.createNotification({ userId: a.userId, type: NotificationType.ANNOUNCEMENT, title, message, data })
      )
    );
  } catch (e) {
    console.error('Failed to notify admins:', e);
  }
}

export class VenueBookingService {
  /** Check a slot; if taken, include alternative venues and times. */
  async checkAvailability(
    venueId: string,
    start: Date,
    end: Date,
    expectedAttendees?: number
  ): Promise<AvailabilityResult> {
    const venue = await venueRepository.getVenueById(venueId);
    const conflicts = await conflictDetectionService.detectConflicts(venueId, start, end);
    const unavailable = !venue || !venue.isAvailable;
    const tooSmall = !!venue && !!expectedAttendees && venue.capacity < expectedAttendees;

    let alternatives: Alternatives = { venues: [], slots: [] };
    if (conflicts.length > 0 || unavailable || tooSmall) {
      const [venues, slots] = await Promise.all([
        venue ? conflictDetectionService.getAlternativeVenues(venueId, start, end).catch(() => []) : Promise.resolve([]),
        venue && !unavailable ? conflictDetectionService.getAlternativeSlots(venueId, start, end).catch(() => []) : Promise.resolve([]),
      ]);
      alternatives = {
        venues: expectedAttendees ? venues.filter((v) => v.capacity >= expectedAttendees) : venues,
        slots,
      };
    }

    return {
      available: conflicts.length === 0 && !unavailable,
      venue,
      conflicts,
      alternatives,
      capacityWarning: tooSmall ? `${venue!.name} seats ${venue!.capacity}, fewer than the ${expectedAttendees} expected.` : undefined,
    };
  }

  /**
   * Officer: request a venue for an event (kind EVENT) or a club meeting (kind CLUB).
   * Throws VenueConflictError (with alternatives) if the slot is taken. The booking and its 30-minute slot
   * locks are written in ONE transaction, so two overlapping requests can't both succeed, even at the
   * same instant (Firestore rules also refuse to overwrite an existing lock).
   */
  async requestBooking(params: {
    venueId: string;
    eventId?: string;
    clubId: string;
    title: string;
    start: Date;
    end: Date;
    requestedBy: string;
    expectedAttendees?: number;
    kind?: 'EVENT' | 'CLUB';
  }): Promise<Booking> {
    const { venueId, clubId, title, start, end, requestedBy, expectedAttendees } = params;
    const eventId = params.eventId || '';
    const kind = params.kind || (eventId ? 'EVENT' : 'CLUB');
    if (end.getTime() <= start.getTime()) throw new Error('End time must be after start time.');
    if (end.getTime() - start.getTime() > MAX_BOOKING_MS) throw new Error('A venue can be booked for at most 2 days at a time.');

    // 1) Friendly check first (also finds older bookings made before slot locks existed)
    const check = await this.checkAvailability(venueId, start, end, expectedAttendees);
    if (!check.venue) throw new Error('Venue not found.');
    if (!check.venue.isAvailable) {
      throw new VenueConflictError(`${check.venue.name} is not open for bookings.`, [], check.alternatives);
    }
    if (check.conflicts.length > 0) {
      throw new VenueConflictError(`${check.venue.name} is already booked at that time.`, check.conflicts, check.alternatives);
    }

    // 2) Atomic reservation
    const keys = slotKeys(venueId, start, end);
    const bookingRef = doc(collection(db, 'bookings'));
    const data = {
      venueId,
      eventId,
      clubId,
      title,
      requestedBy,
      expectedAttendees: expectedAttendees || 0,
      startTime: Timestamp.fromDate(start),
      endTime: Timestamp.fromDate(end),
      status: BookingStatus.PENDING,
      createdAt: Timestamp.now(),
      kind,
      slotKeys: keys,
    };
    try {
      await runTransaction(db, async (tx) => {
        const locks = await Promise.all(keys.map((k) => tx.get(doc(db, 'venueLocks', k))));
        if (locks.some((l) => l.exists())) throw new Error('SLOT_TAKEN');
        tx.set(bookingRef, data);
        keys.forEach((k) => {
          const slot = Number(k.slice(venueId.length + 1));
          tx.set(doc(db, 'venueLocks', k), { venueId, slot, bookingId: bookingRef.id, createdAt: Timestamp.now() });
        });
      });
    } catch (e: any) {
      if (e?.message === 'SLOT_TAKEN' || e?.code === 'permission-denied' || e?.code === 'aborted') {
        const again = await this.checkAvailability(venueId, start, end, expectedAttendees);
        throw new VenueConflictError(`${check.venue.name} was just booked by someone else for that time.`, again.conflicts, again.alternatives);
      }
      throw e;
    }

    const booking = { bookingId: bookingRef.id, ...data } as Booking;
    if (eventId) {
      // The venue isn't shown to students until an admin approves it.
      await updateDoc(doc(db, 'events', eventId), { venueStatus: 'PENDING', requestedVenueName: check.venue.name, location: '' }).catch(() => undefined);
    }
    notifyAdmins(
      kind === 'CLUB' ? 'New club venue request' : 'New venue request',
      `${title}: ${check.venue.name}, ${fmt(start)}`,
      { bookingId: booking.bookingId, venueId, link: '/admin/venues' }
    );
    return booking;
  }

  /** Bookings requested by a club (newest first), for the Club Details status list. */
  async getBookingsForClub(clubId: string): Promise<Booking[]> {
    const snap = await getDocs(query(collection(db, 'bookings'), where('clubId', '==', clubId), limit(50)));
    return snap.docs
      .map((d) => ({ ...d.data(), bookingId: d.id } as Booking))
      .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
  }

  /** Free the slot locks of a booking that no longer holds the venue (rejected / cancelled). */
  private async releaseLocks(booking: Booking): Promise<void> {
    const keys = booking.slotKeys || [];
    if (!keys.length) return;
    try {
      const batch = writeBatch(db);
      keys.forEach((k) => batch.delete(doc(db, 'venueLocks', k)));
      await batch.commit();
    } catch (e) {
      console.warn('Could not release venue locks:', e);
    }
  }

  /** Admin: list pending requests, oldest first. */
  async getPendingRequests(max = 50): Promise<Booking[]> {
    const snap = await getDocs(
      query(collection(db, 'bookings'), where('status', '==', BookingStatus.PENDING), orderBy('createdAt', 'asc'), limit(max))
    );
    return snap.docs.map((d) => ({ ...d.data(), bookingId: d.id } as Booking));
  }

  /** Bookings for one event (to show status on the officer's screens). */
  async getBookingsForEvent(eventId: string): Promise<Booking[]> {
    const snap = await getDocs(query(collection(db, 'bookings'), where('eventId', '==', eventId), limit(10)));
    return snap.docs.map((d) => ({ ...d.data(), bookingId: d.id } as Booking));
  }

  /** Admin: approve. Re-checks for approved overlaps and alerts other pending requesters. */
  async approve(bookingId: string, adminId: string, note?: string): Promise<void> {
    const snap = await getDoc(doc(db, 'bookings', bookingId));
    if (!snap.exists()) throw new Error('Booking not found.');
    const booking = { bookingId, ...snap.data() } as Booking;
    if (booking.status !== BookingStatus.PENDING) throw new Error('This request was already handled.');
    audit('VENUE_APPROVED', 'EVENT', booking.eventId || bookingId, `Approved venue for "${(booking as any).title || bookingId}"${note ? `: ${note}` : ''}`);

    const start = booking.startTime.toDate();
    const end = booking.endTime.toDate();
    const overlaps = await conflictDetectionService.detectConflicts(booking.venueId, start, end, bookingId);
    const approvedClash = overlaps.find((b) => b.status === BookingStatus.CONFIRMED);
    if (approvedClash) {
      throw new Error(`Already approved: "${approvedClash.title || 'another booking'}" overlaps this slot. Reject this request or ask the club to pick another time.`);
    }

    await bookingRepository.updateBooking(bookingId, {
      status: BookingStatus.CONFIRMED,
      reviewedBy: adminId,
      reviewedAt: Timestamp.now(),
      ...(note ? { reviewNote: note } : {}),
    });

    const venue = await venueRepository.getVenueById(booking.venueId);
    const venueName = venue?.name || 'the venue';
    // The event now shows the confirmed venue to everyone.
    if (booking.eventId) {
      await updateDoc(doc(db, 'events', booking.eventId), {
        venueStatus: 'APPROVED', venueId: booking.venueId, location: venueName, requestedVenueName: venueName,
      }).catch((e) => console.error('Could not confirm event venue:', e));
    }
    emailBookingDecision(bookingId);
    if (booking.eventId) {
      catalogService.refreshShared();
      // Tell the club manager and everyone registered where the event now takes place.
      notifyVenueConfirmed(booking, venueName, start, booking.requestedBy || '').catch((e) => console.warn('Venue notifications failed:', e));
    }
    if (booking.requestedBy) {
      notificationService
        .createNotification({
          userId: booking.requestedBy,
          type: NotificationType.ANNOUNCEMENT,
          title: 'Venue approved ✅',
          message: `${booking.title || 'Your booking'}: ${venueName}, ${fmt(start)}${note ? ` — ${note}` : ''}`,
          data: { bookingId, eventId: booking.eventId },
        })
        .catch((e) => console.error(e));
    }

    // Smart conflict alert: overlapping pending requests can no longer get this slot.
    const pendingClashes = overlaps.filter((b) => b.status === BookingStatus.PENDING && b.requestedBy);
    for (const other of pendingClashes) {
      notificationService
        .createNotification({
          userId: other.requestedBy!,
          type: NotificationType.ANNOUNCEMENT,
          title: 'Venue conflict ⚠️',
          message: `${venueName} was just given to another event at ${fmt(start)}. Please choose another venue or time for "${other.title || 'your event'}".`,
          data: { bookingId: other.bookingId, eventId: other.eventId },
        })
        .catch((e) => console.error(e));
    }
  }

  /** Admin: reject with an optional reason. */
  async reject(bookingId: string, adminId: string, note?: string): Promise<void> {
    const snap = await getDoc(doc(db, 'bookings', bookingId));
    if (!snap.exists()) throw new Error('Booking not found.');
    const booking = { bookingId, ...snap.data() } as Booking;
    audit('VENUE_DECLINED', 'EVENT', booking.eventId || bookingId, `Declined venue for "${(booking as any).title || bookingId}"${note ? `: ${note}` : ''}`);
    await bookingRepository.updateBooking(bookingId, {
      status: BookingStatus.REJECTED,
      reviewedBy: adminId,
      reviewedAt: Timestamp.now(),
      ...(note ? { reviewNote: note } : {}),
    });
    await this.releaseLocks(booking);
    if (booking.eventId) {
      await updateDoc(doc(db, 'events', booking.eventId), { venueStatus: 'REJECTED', location: '' })
        .catch((e) => console.error('Could not update event venue status:', e));
    }
    emailBookingDecision(bookingId);
    if (booking.eventId) catalogService.refreshShared();
    if (booking.requestedBy) {
      notificationService
        .createNotification({
          userId: booking.requestedBy,
          type: NotificationType.ANNOUNCEMENT,
          title: 'Venue request declined',
          message: `${booking.title || 'Your booking'} at ${fmt(booking.startTime.toDate())}${note ? `: ${note}` : ''}. You can request another venue.`,
          data: { bookingId, eventId: booking.eventId },
        })
        .catch((e) => console.error(e));
    }
  }

  /** Requester: withdraw a request/booking. */
  async cancel(bookingId: string): Promise<void> {
    const snap = await getDoc(doc(db, 'bookings', bookingId));
    await bookingRepository.updateBooking(bookingId, { status: BookingStatus.CANCELLED });
    if (snap.exists()) await this.releaseLocks({ bookingId, ...snap.data() } as Booking);
  }
}

export const venueBookingService = new VenueBookingService();
