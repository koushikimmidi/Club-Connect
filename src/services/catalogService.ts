/// <reference types="vite/client" />
import { Timestamp, collection, getDocs, orderBy, query, where, limit } from 'firebase/firestore';
import { auth, db } from './firebase';
import { Club, Event, Venue } from '../types';

/**
 * Public catalog: clubs, recent/upcoming events and venues.
 *
 * This is what every student browses, so it is the biggest consumer of the free
 * 50k reads/day quota. Sources, in order:
 *   1. In-memory + localStorage cache (10 minutes)        → 0 reads
 *   2. Cloudflare Worker `/catalog` (if VITE_WORKER_URL)  → 0 Firestore reads per student
 *      (the Worker rebuilds it from Firestore every 10 minutes)
 *   3. Firestore fallback with bounded queries            → ~clubs + ~events reads
 *
 * After an officer creates/edits a club or event, call `catalogService.invalidate()` so
 * their own screen refreshes immediately; other students see it within 10 minutes.
 */

const WORKER_URL = (import.meta.env.VITE_WORKER_URL as string | undefined)?.replace(/\/$/, '');
const CACHE_KEY = 'cc_catalog_v1';
const CACHE_TTL_MS = 10 * 60 * 1000;
const PAST_EVENTS_WINDOW_MS = 60 * 24 * 60 * 60 * 1000; // keep 60 days of past events
const MAX_EVENTS = 400;

export interface Catalog {
  clubs: Club[];
  events: Event[];
  venues: Venue[];
  generatedAt: number;
  source: 'worker' | 'firestore';
}

// ---------- (de)serialization: Firestore Timestamps <-> JSON ----------
function toJSONSafe(value: any): any {
  if (value instanceof Timestamp) return { __ts: value.toMillis() };
  if (value && typeof value === 'object' && typeof value.toMillis === 'function' && 'seconds' in value) {
    return { __ts: value.toMillis() };
  }
  if (Array.isArray(value)) return value.map(toJSONSafe);
  if (value && typeof value === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) out[k] = toJSONSafe(v);
    return out;
  }
  return value;
}

function revive(value: any): any {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (typeof value.__ts === 'number' && Object.keys(value).length === 1) return Timestamp.fromMillis(value.__ts);
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) out[k] = revive(v);
    return out;
  }
  if (Array.isArray(value)) return value.map(revive);
  return value;
}

// ---------- cache ----------
let memory: Catalog | null = null;
let inFlight: Promise<Catalog> | null = null;

function readLocal(): Catalog | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = revive(JSON.parse(raw)) as Catalog;
    return parsed && Array.isArray(parsed.clubs) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocal(cat: Catalog) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(toJSONSafe(cat)));
  } catch {
    /* storage full or blocked: memory cache still works */
  }
}

const isFresh = (cat: Catalog | null, maxAgeMs = CACHE_TTL_MS) => !!cat && Date.now() - cat.generatedAt < maxAgeMs;

// ---------- loaders ----------
async function loadFromWorker(): Promise<Catalog> {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in');
  const token = await user.getIdToken();
  const res = await fetch(`${WORKER_URL}/catalog`, {
    headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Catalog request failed (${res.status})`);
  const data = revive(await res.json());
  return {
    clubs: data.clubs || [],
    events: data.events || [],
    venues: data.venues || [],
    generatedAt: Date.now(),
    source: 'worker',
  };
}

async function loadFromFirestore(): Promise<Catalog> {
  const since = Timestamp.fromMillis(Date.now() - PAST_EVENTS_WINDOW_MS);
  const [clubsSnap, eventsSnap, venuesSnap] = await Promise.all([
    getDocs(collection(db, 'clubs')),
    getDocs(query(collection(db, 'events'), where('startTime', '>=', since), orderBy('startTime', 'asc'), limit(MAX_EVENTS))),
    getDocs(collection(db, 'venues')),
  ]);
  return {
    clubs: clubsSnap.docs.map((d) => ({ ...d.data(), clubId: d.id } as Club)),
    events: eventsSnap.docs.map((d) => ({ ...d.data(), eventId: d.id } as Event)),
    venues: venuesSnap.docs.map((d) => ({ ...d.data(), venueId: d.id } as Venue)),
    generatedAt: Date.now(),
    source: 'firestore',
  };
}

export class CatalogService {
  /** `maxAgeMs` lets a screen ask for a fresher copy from the Worker (still no Firestore reads). */
  async getCatalog(forceRefresh = false, maxAgeMs = CACHE_TTL_MS): Promise<Catalog> {
    if (!forceRefresh) {
      if (isFresh(memory, maxAgeMs)) return memory!;
      const local = readLocal();
      if (isFresh(local, maxAgeMs)) {
        memory = local;
        return local!;
      }
    }
    if (inFlight) return inFlight;

    inFlight = (async () => {
      let cat: Catalog;
      if (WORKER_URL && !forceRefresh) {
        try {
          cat = await loadFromWorker();
        } catch (err) {
          console.warn('Worker catalog unavailable, falling back to Firestore:', err);
          cat = await loadFromFirestore();
        }
      } else {
        cat = await loadFromFirestore();
      }
      memory = cat;
      writeLocal(cat);
      return cat;
    })();

    try {
      return await inFlight;
    } finally {
      inFlight = null;
    }
  }

  async getClubs(forceRefresh = false): Promise<Club[]> {
    return (await this.getCatalog(forceRefresh)).clubs;
  }

  async getEvents(forceRefresh = false, maxAgeMs = CACHE_TTL_MS): Promise<Event[]> {
    return (await this.getCatalog(forceRefresh, maxAgeMs)).events;
  }

  async getVenues(forceRefresh = false): Promise<Venue[]> {
    return (await this.getCatalog(forceRefresh)).venues;
  }

  /** Upcoming active events, soonest first. */
  async getUpcomingEvents(max = 20): Promise<Event[]> {
    const now = Date.now();
    return (await this.getEvents())
      // Yearly-calendar (PDF) events live in the Event calendar, not in upcoming lists.
      .filter((e) => (e.startTime as any)?.toMillis?.() > now && e.status === 'ACTIVE' && (e as any).scheduleSource !== 'CALENDAR_PDF')
      .sort((a, b) => (a.startTime as any).toMillis() - (b.startTime as any).toMillis())
      .slice(0, max);
  }

  /**
   * Ask the Worker to rebuild the shared catalog now (officers/admins; at most once a minute), so every
   * student sees a change such as a newly approved venue without waiting for the 10-minute refresh.
   */
  async refreshShared(): Promise<void> {
    this.invalidate();
    if (!WORKER_URL || !auth.currentUser) return;
    try {
      const token = await auth.currentUser.getIdToken();
      await fetch(`${WORKER_URL}/catalog/refresh`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    } catch {
      /* the scheduled refresh will pick it up */
    }
  }

  /** Call after creating/editing/deleting a club, event or venue. */
  invalidate() {
    memory = null;
    try {
      localStorage.removeItem(CACHE_KEY);
    } catch {
      /* ignore */
    }
  }
}

export const catalogService = new CatalogService();
