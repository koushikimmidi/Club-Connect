import { useEffect, useState } from 'react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../services/firebase';
import { pendingVenueEventIds } from '../utils/eventUtils';

let loading: Promise<void> | null = null;
let loadedAt = 0;

/** Loads which events have a venue request waiting for an admin (one small query, refreshed every 5 minutes). */
export function loadPendingVenues(force = false): Promise<void> {
  if (!force && loading && Date.now() - loadedAt < 5 * 60_000) return loading;
  loadedAt = Date.now();
  loading = getDocs(query(collection(db, 'bookings'), where('status', '==', 'PENDING'), limit(300)))
    .then((snap) => {
      pendingVenueEventIds.clear();
      snap.docs.forEach((d) => { const id = (d.data() as any).eventId; if (id) pendingVenueEventIds.add(id); });
    })
    .catch((e) => { console.warn('Could not load venue requests:', e); });
  return loading;
}

/** Re-renders the caller once pending venue requests are known, so unapproved venues show "Not yet decided". */
export function usePendingVenues(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    loadPendingVenues().then(() => { if (alive) setVersion((v) => v + 1); });
    return () => { alive = false; };
  }, []);
  return version;
}
