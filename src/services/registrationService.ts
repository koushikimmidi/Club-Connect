import {
  Timestamp,
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { Event, RSVP, RSVPStatus, NotificationType } from '../types';
import { isRegistrationClosed } from '../utils/eventUtils';
import { notificationService } from './notificationService';

/**
 * Event registration designed for rush hour (hundreds of students the moment a hot event opens).
 *
 * Seats are separate documents: `eventSeats/{eventId}_{seatNo}` for seatNo in [0, capacity).
 * A student claims a random free seat together with their RSVP in one batch. Because a seat that
 * already exists can't be created again (security rules), two students can never get the same
 * seat, and 200 students write to ~200 different documents instead of fighting over one counter
 * (Firestore sustains only about 1 write/second on a single document).
 *
 * - Waitlist: no counter; position = order of joining (registeredAt).
 * - Cancel: your seat is handed straight to the first waitlisted student (who is notified).
 * - Seat counts shown in lists are refreshed by the Worker every 10 minutes; the event page
 *   shows live counts (aggregation query).
 *
 * Load-tested in rules-tests/rsvp-load.test.mjs (results in docs/HARDENING.md).
 */

const RSVPS = 'eventRegistrations';
const SEATS = 'eventSeats';

export class RegistrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RegistrationError';
  }
}

export interface RegistrationResult {
  status: RSVPStatus.CONFIRMED | RSVPStatus.WAITLISTED;
  waitlistPosition: number;
  seatNo: number | null;
  rsvpId: string;
}

export const rsvpDocId = (eventId: string, studentId: string) => `${eventId}_${studentId}`;
export const seatDocId = (eventId: string, seatNo: number) => `${eventId}_${seatNo}`;

const RETRYABLE_CODES = new Set(['aborted', 'unavailable', 'deadline-exceeded']);
async function withRetry<T>(fn: () => Promise<T>, attempts = 6): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (e: any) {
      if (e instanceof RegistrationError || i >= attempts || !RETRYABLE_CODES.has(e?.code)) throw e;
      await new Promise((r) => setTimeout(r, Math.random() * Math.min(2000, 100 * 2 ** i)));
    }
  }
}

async function findLegacyActiveRSVP(eventId: string, studentId: string): Promise<RSVP | null> {
  const snap = await getDocs(
    query(collection(db, RSVPS), where('eventId', '==', eventId), where('studentId', '==', studentId), limit(5))
  );
  const active = snap.docs
    .map((d) => ({ ...d.data(), rsvpId: d.id } as RSVP))
    .find((r) => r.status === RSVPStatus.CONFIRMED || r.status === RSVPStatus.WAITLISTED);
  return active || null;
}

/** Live counts (2 cheap aggregation reads). */
export async function getLiveCounts(eventId: string): Promise<{ confirmed: number; waitlisted: number }> {
  const [seats, waiting] = await Promise.all([
    getCountFromServer(query(collection(db, SEATS), where('eventId', '==', eventId))),
    getCountFromServer(query(collection(db, RSVPS), where('eventId', '==', eventId), where('status', '==', RSVPStatus.WAITLISTED))),
  ]);
  return { confirmed: seats.data().count, waitlisted: waiting.data().count };
}

/** 1-based waitlist position (people who joined earlier + 1). */
export async function getWaitlistPosition(eventId: string, registeredAt: Timestamp): Promise<number> {
  const ahead = await getCountFromServer(
    query(collection(db, RSVPS), where('eventId', '==', eventId), where('status', '==', RSVPStatus.WAITLISTED), where('registeredAt', '<', registeredAt))
  );
  return ahead.data().count + 1;
}

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class RegistrationService {
  /** Register a student for an event (a confirmed seat if one is free, otherwise the waitlist). */
  async register(studentId: string, eventId: string): Promise<RegistrationResult> {
    if (!studentId || !eventId) throw new RegistrationError('Missing student or event.');

    const eventSnap = await getDoc(doc(db, 'events', eventId));
    if (!eventSnap.exists()) throw new RegistrationError('This event no longer exists.');
    const event = { eventId, ...eventSnap.data() } as Event;
    if (isRegistrationClosed(event)) throw new RegistrationError('Registrations are closed for this event.');

    // Only student accounts register; club managers and admins run events instead.
    const person = await getDoc(doc(db, 'users', studentId));
    const role = person.exists() ? (person.data().role as string | undefined) : undefined;
    if (role && role !== 'STUDENT') {
      throw new RegistrationError("Club managers and admins don't register for events.");
    }

    if (event.clubId && event.clubId !== 'unassigned') {
      const club = await getDoc(doc(db, 'clubs', event.clubId));
      const memberIds: string[] = (club.data()?.memberIds as string[]) || [];
      if (club.exists() && !memberIds.includes(studentId)) {
        throw new RegistrationError('Join the club first to register for its events.');
      }
    }

    const rsvpRef = doc(db, RSVPS, rsvpDocId(eventId, studentId));
    const existing = await getDoc(rsvpRef);
    const existingStatus = existing.exists() ? (existing.data().status as RSVPStatus) : null;
    if (existingStatus === RSVPStatus.CONFIRMED || existingStatus === RSVPStatus.WAITLISTED) {
      throw new RegistrationError('You are already registered for this event.');
    }
    // Older RSVPs used random IDs
    const legacy = await findLegacyActiveRSVP(eventId, studentId);
    if (legacy && legacy.rsvpId !== rsvpRef.id) throw new RegistrationError('You are already registered for this event.');

    const capacity = Math.max(0, Math.floor(Number(event.capacity || 0)));
    const base = { eventId, studentId, waitlistPosition: 0 };

    // Unlimited event: confirmed without a seat
    if (capacity === 0) {
      await withRetry(() => writeBatch(db).set(rsvpRef, { ...base, status: RSVPStatus.CONFIRMED, seatNo: null, registeredAt: Timestamp.now() }).commit());
      return { status: RSVPStatus.CONFIRMED, waitlistPosition: 0, seatNo: null, rsvpId: rsvpRef.id };
    }

    const claim = async (seatNo: number): Promise<boolean> => {
      const batch = writeBatch(db);
      batch.set(rsvpRef, { ...base, status: RSVPStatus.CONFIRMED, seatNo, registeredAt: Timestamp.now() });
      batch.set(doc(db, SEATS, seatDocId(eventId, seatNo)), { eventId, seatNo, studentId, claimedAt: Timestamp.now() });
      try {
        await batch.commit();
        return true;
      } catch (e: any) {
        // Seat already taken (rules reject overwriting someone else's seat)
        if (e?.code === 'permission-denied' || e?.code === 'already-exists' || e?.code === 'aborted') return false;
        throw e;
      }
    };

    let taken = (await getLiveCounts(eventId)).confirmed;
    if (taken < capacity) {
      // 1) Random probing: concurrent students spread across different seats.
      const tried = new Set<number>();
      for (let attempt = 0; attempt < 24 && tried.size < capacity; attempt++) {
        let n = Math.floor(Math.random() * capacity);
        while (tried.has(n)) n = (n + 1) % capacity;
        tried.add(n);
        if (await claim(n)) return { status: RSVPStatus.CONFIRMED, waitlistPosition: 0, seatNo: n, rsvpId: rsvpRef.id };
        if (attempt === 11) {
          taken = (await getLiveCounts(eventId)).confirmed;
          if (taken >= capacity) break;
        }
      }
      // 2) Nearly full: look up exactly which seats are free (reads the taken seats once).
      if (taken < capacity) {
        const takenSnap = await getDocs(query(collection(db, SEATS), where('eventId', '==', eventId)));
        const takenSet = new Set(takenSnap.docs.map((d) => Number((d.data() as any).seatNo)));
        const free = shuffle(Array.from({ length: capacity }, (_, i) => i).filter((i) => !takenSet.has(i) && !tried.has(i)));
        for (const n of free.slice(0, 15)) {
          if (await claim(n)) return { status: RSVPStatus.CONFIRMED, waitlistPosition: 0, seatNo: n, rsvpId: rsvpRef.id };
        }
      }
    }

    // 3) Full: join the waitlist (no shared counter to fight over)
    const registeredAt = Timestamp.now();
    await withRetry(() => writeBatch(db).set(rsvpRef, { ...base, status: RSVPStatus.WAITLISTED, seatNo: null, registeredAt }).commit());
    const position = await getWaitlistPosition(eventId, registeredAt).catch(() => 0);
    return { status: RSVPStatus.WAITLISTED, waitlistPosition: position, seatNo: null, rsvpId: rsvpRef.id };
  }

  /**
   * Cancel a registration. A confirmed seat goes straight to the first person on the waitlist
   * (in the same transaction), who is notified.
   */
  async cancel(studentId: string, eventId: string, rsvpId?: string): Promise<{ promotedStudentId: string | null }> {
    const id = rsvpId || rsvpDocId(eventId, studentId);
    const rsvpRef = doc(db, RSVPS, id);

    const candidateSnap = await getDocs(
      query(collection(db, RSVPS), where('eventId', '==', eventId), where('status', '==', RSVPStatus.WAITLISTED), orderBy('registeredAt', 'asc'), limit(1))
    ).catch(() => null);
    const candidateRef = candidateSnap && !candidateSnap.empty ? candidateSnap.docs[0].ref : null;

    const result = await withRetry(() =>
      runTransaction(db, async (tx): Promise<{ promotedStudentId: string | null; eventName?: string }> => {
        const rsvpSnap = await tx.get(rsvpRef);
        if (!rsvpSnap.exists()) throw new RegistrationError('Registration not found.');
        const rsvp = rsvpSnap.data() as RSVP & { seatNo?: number | null };
        if (rsvp.studentId !== studentId) throw new RegistrationError('This registration belongs to someone else.');
        if (rsvp.status === RSVPStatus.CANCELLED) return { promotedStudentId: null };

        const seatNo = typeof rsvp.seatNo === 'number' ? rsvp.seatNo : null;
        const cancelled = { status: RSVPStatus.CANCELLED, seatNo: null, waitlistPosition: 0, cancelledAt: Timestamp.now() };

        if (rsvp.status === RSVPStatus.CONFIRMED && seatNo !== null) {
          const seatRef = doc(db, SEATS, seatDocId(eventId, seatNo));
          let candidate: { ref: typeof rsvpRef; studentId: string } | null = null;
          if (candidateRef && candidateRef.id !== id && id === rsvpDocId(eventId, studentId)) {
            const c = await tx.get(candidateRef);
            if (c.exists() && c.data().status === RSVPStatus.WAITLISTED) candidate = { ref: candidateRef as typeof rsvpRef, studentId: c.data().studentId };
          }
          tx.update(rsvpRef, cancelled);
          if (candidate) {
            tx.update(seatRef, { studentId: candidate.studentId, claimedAt: Timestamp.now() });
            tx.update(candidate.ref, { status: RSVPStatus.CONFIRMED, seatNo, promotedAt: Timestamp.now(), waitlistPosition: 0 });
            return { promotedStudentId: candidate.studentId, eventName: undefined };
          }
          tx.delete(seatRef);
          return { promotedStudentId: null };
        }

        // Waitlisted, or an older confirmed RSVP without a seat
        tx.update(rsvpRef, cancelled);
        return { promotedStudentId: null };
      })
    );

    if (result.promotedStudentId) {
      const ev = await getDoc(doc(db, 'events', eventId)).catch(() => null);
      notificationService
        .createNotification({
          userId: result.promotedStudentId,
          type: NotificationType.WAITLIST_SPOT_AVAILABLE,
          title: 'You got a seat! 🎉',
          message: `A spot opened up for "${(ev?.data() as any)?.name || 'the event'}" and you've been moved off the waitlist.`,
          data: { eventId, link: `/events/${eventId}` },
        })
        .catch((e) => console.error('Failed to notify promoted student:', e));
    }
    return { promotedStudentId: result.promotedStudentId };
  }
}

export const registrationService = new RegistrationService();
