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

/** After an admin moves an event: the club manager, whoever booked it and registered students get the new venue. */
async function notifyVenueChanged(eventId: string, clubId: string, name: string, place: string, start: Date, adminId: string, bookedBy?: string) {
  const [clubSnap, regs] = await Promise.all([
    clubId ? getDoc(doc(db, 'clubs', clubId)) : Promise.resolve(null),
    getDocs(query(collection(db, 'eventRegistrations'), where('eventId', '==', eventId), limit(5000))),
  ]);
  const ids = new Set<string>();
  const managerId = (clubSnap?.data() as any)?.managerId as string | undefined;
  if (managerId) ids.add(managerId);
  if (bookedBy) ids.add(bookedBy);
  regs.docs.forEach((d) => {
    const r = d.data() as any;
    if (r.studentId && ['CONFIRMED', 'WAITLISTED'].includes(r.status)) ids.add(r.studentId);
  });
  ids.delete(adminId);
  const message = place ? `"${name}" will now be held at ${place} (${fmt(start)}).` : `The venue of "${name}" (${fmt(start)}) is not decided yet. You'll see it on the event page once it is set.`;
  const list = Array.from(ids);
  for (let i = 0; i < list.length; i += 450) {
    const batch = writeBatch(db);
    list.slice(i, i + 450).forEach((userId) => batch.set(doc(collection(db, 'notifications')), {
      userId, type: NotificationType.EVENT_UPDATED, title: `Venue changed: ${name}`, message,
      data: { link: `/events/${eventId}`, eventId, ...(clubId ? { clubId } : {}) },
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
    /** Admins only (enforced by the rules): book the venue outright instead of leaving a request to approve. */
    confirmed?: boolean;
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
      status: params.confirmed ? BookingStatus.CONFIRMED : BookingStatus.PENDING,
      ...(params.confirmed ? { reviewedBy: requestedBy, reviewedAt: Timestamp.now() } : {}),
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
    if (params.confirmed) {
      if (eventId) await updateDoc(doc(db, 'events', eventId), { venueStatus: 'APPROVED', venueId, location: check.venue.name, requestedVenueName: check.venue.name });
      return booking;
    }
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

  /**
   * Admin: save an event's details together with its venue. The event, its booking and the 30-minute slot locks
   * change in ONE transaction, so a refused venue changes nothing and the old venue is freed only if the new one is
   * taken. `venue` is a listed venue, a free-text place (no booking), or null to keep the current venue; keeping it
   * while the time changes moves the booking along. Throws VenueConflictError (with alternatives) if it's taken.
   */
  async saveEventAsAdmin(params: {
    event: { eventId: string; clubId: string };
    details: Record<string, any>;
    title: string;
    start: Date;
    end: Date;
    timeChanged: boolean;
    venue: { venueId: string } | { place: string } | null;
    adminId: string;
    expectedAttendees?: number;
  }): Promise<void> {
    const { event, details, title, start, end, timeChanged, venue, adminId, expectedAttendees } = params;
    const eventRef = doc(db, 'events', event.eventId);
    if (!venue && !timeChanged) {
      await updateDoc(eventRef, details);
      return;
    }
    const active = (await this.getBookingsForEvent(event.eventId))
      .filter((b) => b.status === BookingStatus.PENDING || b.status === BookingStatus.CONFIRMED)
      .sort((a, b) => (a.status === b.status ? 0 : a.status === BookingStatus.CONFIRMED ? -1 : 1));
    const current = active[0] as Booking | undefined;
    const venueId = venue ? ('venueId' in venue ? venue.venueId : '') : current?.venueId || '';
    if (!venue && !venueId) { // nothing booked, so there is no booking to move
      await updateDoc(eventRef, details);
      return;
    }

    let venueName = '';
    if (venueId) {
      if (end.getTime() - start.getTime() > MAX_BOOKING_MS) throw new Error('A venue can be booked for at most 2 days at a time.');
      const check = await this.checkAvailability(venueId, start, end, expectedAttendees);
      if (!check.venue) throw new Error('Venue not found.');
      if (!check.venue.isAvailable) throw new VenueConflictError(`${check.venue.name} is not open for bookings.`, [], check.alternatives);
      const others = check.conflicts.filter((b) => !active.some((a) => a.bookingId === b.bookingId));
      if (others.length) throw new VenueConflictError(`${check.venue.name} is already booked at that time.`, others, check.alternatives);
      venueName = check.venue.name;
    }
    const place = venue && 'place' in venue ? venue.place : venueName;
    const keys = venueId ? slotKeys(venueId, start, end) : [];
    const own = new Set(active.map((b) => b.bookingId));
    const oldKeys = active.flatMap((b) => b.slotKeys || []);
    const bookingRef = current ? doc(db, 'bookings', current.bookingId) : doc(collection(db, 'bookings'));
    // An admin choosing a venue confirms it; only moving the time leaves a waiting request waiting.
    const status = venue ? BookingStatus.CONFIRMED : current!.status;

    try {
      await runTransaction(db, async (tx) => {
        const all = Array.from(new Set([...keys, ...oldKeys]));
        const snaps = await Promise.all(all.map((k) => tx.get(doc(db, 'venueLocks', k))));
        // The kept locks must belong to the booking we keep; an extra booking's locks can't be handed over.
        const holder = new Map(all.map((k, i) => [k, snaps[i].exists() ? String((snaps[i].data() as any).bookingId) : '']));
        if (keys.some((k) => holder.get(k) && !own.has(holder.get(k)!))) throw new Error('SLOT_TAKEN');
        tx.update(eventRef, venue ? {
          ...details, venueId, location: place, requestedVenueName: venueName, venueStatus: venueId ? 'APPROVED' : 'NONE',
        } : details);
        if (venueId) {
          const slot = {
            venueId, title, startTime: Timestamp.fromDate(start), endTime: Timestamp.fromDate(end), status, slotKeys: keys,
            expectedAttendees: expectedAttendees || 0,
            ...(venue ? { reviewedBy: adminId, reviewedAt: Timestamp.now() } : {}),
          };
          if (current) tx.update(bookingRef, slot);
          else tx.set(bookingRef, { ...slot, eventId: event.eventId, clubId: event.clubId, requestedBy: adminId, kind: 'EVENT', createdAt: Timestamp.now() });
        }
        active.filter((b) => !venueId || b !== current).forEach((b) => tx.update(doc(db, 'bookings', b.bookingId), { status: BookingStatus.CANCELLED }));
        oldKeys.filter((k) => !keys.includes(k) && own.has(holder.get(k) || '')).forEach((k) => tx.delete(doc(db, 'venueLocks', k)));
        keys.filter((k) => !holder.get(k)).forEach((k) => tx.set(doc(db, 'venueLocks', k), {
          venueId, slot: Number(k.slice(venueId.length + 1)), bookingId: bookingRef.id, createdAt: Timestamp.now(),
        }));
      });
    } catch (e: any) {
      if (e?.message !== 'SLOT_TAKEN') throw e;
      const again = await this.checkAvailability(venueId, start, end, expectedAttendees);
      throw new VenueConflictError(`${venueName} is already booked at that time.`, again.conflicts, again.alternatives);
    }
    if (venue) {
      audit('VENUE_CHANGED', 'EVENT', event.eventId, `Changed the venue of "${title}" to ${place || 'not decided'}`);
      notifyVenueChanged(event.eventId, event.clubId, title, place, start, adminId, current?.requestedBy)
        .catch((e) => console.warn('Venue change notifications failed:', e));
    }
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
