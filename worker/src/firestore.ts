/**
 * Minimal Firestore REST client for the Worker.
 * Timestamps are converted to `{ __ts: millis }` so the web app can revive them as
 * Firestore Timestamps (see src/services/catalogService.ts in the app).
 */

type FsValue = Record<string, any>;

export function decodeValue(v: FsValue): any {
  if (v == null) return null;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return { __ts: Date.parse(v.timestampValue) };
  if ('stringValue' in v) return v.stringValue;
  if ('bytesValue' in v) return v.bytesValue;
  if ('referenceValue' in v) return v.referenceValue;
  if ('geoPointValue' in v) return v.geoPointValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
  return null;
}

export function decodeFields(fields: Record<string, FsValue>): Record<string, any> {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(fields || {})) out[k] = decodeValue(v);
  return out;
}

export function encodeValue(x: any): FsValue {
  if (x === null || x === undefined) return { nullValue: null };
  if (typeof x === 'boolean') return { booleanValue: x };
  if (typeof x === 'number') return Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x };
  if (typeof x === 'string') return { stringValue: x };
  if (x instanceof Date) return { timestampValue: x.toISOString() };
  if (typeof x === 'object' && typeof x.__ts === 'number' && Object.keys(x).length === 1) {
    return { timestampValue: new Date(x.__ts).toISOString() };
  }
  if (Array.isArray(x)) return { arrayValue: { values: x.map(encodeValue) } };
  if (typeof x === 'object') return { mapValue: { fields: encodeFields(x) } };
  return { stringValue: String(x) };
}

export function encodeFields(obj: Record<string, any>): Record<string, FsValue> {
  const out: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = encodeValue(v);
  }
  return out;
}

export interface FsDoc {
  id: string;
  data: Record<string, any>;
}

const idFromName = (name: string) => name.substring(name.lastIndexOf('/') + 1);

export class FirestoreRest {
  private base: string;
  private root: string;
  private getToken: () => Promise<string>;

  constructor(projectId: string, getToken: () => Promise<string>) {
    this.getToken = getToken;
    this.root = `projects/${projectId}/databases/(default)/documents`;
    this.base = `https://firestore.googleapis.com/v1/${this.root}`;
  }

  /** Full resource name for a document path like "users/abc". */
  name(path: string): string {
    return `${this.root}/${path}`;
  }

  /** Atomically apply up to 500 writes in ONE request (build them with the W helpers). */
  async commit(writes: any[]): Promise<void> {
    for (let i = 0; i < writes.length; i += 450) {
      await this.request(`${this.base}:commit`, { method: 'POST', body: JSON.stringify({ writes: writes.slice(i, i + 450) }) });
    }
  }

  /** Read many documents (any collections) in ONE request. Missing docs map to null. */
  async batchGet(paths: string[], fields?: string[]): Promise<Map<string, FsDoc | null>> {
    const out = new Map<string, FsDoc | null>();
    const unique = Array.from(new Set(paths));
    for (let i = 0; i < unique.length; i += 200) {
      const chunk = unique.slice(i, i + 200);
      const body: any = { documents: chunk.map((p) => this.name(p)) };
      if (fields?.length) body.mask = { fieldPaths: fields };
      const rows = (await this.request(`${this.base}:batchGet`, { method: 'POST', body: JSON.stringify(body) })) as any[];
      for (const r of rows || []) {
        if (r.found) {
          const path = r.found.name.substring(this.root.length + 1);
          out.set(path, { id: idFromName(r.found.name), data: decodeFields(r.found.fields || {}) });
          this.readsUsed++;
        } else if (r.missing) {
          out.set(r.missing.substring(this.root.length + 1), null);
        }
      }
    }
    return out;
  }

  /** Number of documents read by this instance (for logging / quota awareness). */
  readsUsed = 0;

  private async request(url: string, init: RequestInit = {}): Promise<any> {
    const token = await this.getToken();
    const res = await fetch(url, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Firestore ${init.method || 'GET'} failed (${res.status}): ${await res.text()}`);
    return res.json();
  }

  async getDoc(path: string, fields?: string[]): Promise<FsDoc | null> {
    const mask = fields?.length ? '?' + fields.map((f) => `mask.fieldPaths=${encodeURIComponent(f)}`).join('&') : '';
    const doc = await this.request(`${this.base}/${path}${mask}`);
    if (!doc) return null;
    this.readsUsed++;
    return { id: idFromName(doc.name), data: decodeFields(doc.fields || {}) };
  }

  /** List a whole collection, optionally only some fields (smaller payloads = less CPU). */
  async listAll(collectionId: string, fields?: string[], pageSize = 300): Promise<FsDoc[]> {
    const out: FsDoc[] = [];
    let pageToken = '';
    const mask = fields?.length ? fields.map((f) => `&mask.fieldPaths=${encodeURIComponent(f)}`).join('') : '';
    do {
      const url = `${this.base}/${collectionId}?pageSize=${pageSize}${mask}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
      const page = await this.request(url);
      for (const d of page?.documents || []) {
        out.push({ id: idFromName(d.name), data: decodeFields(d.fields || {}) });
      }
      this.readsUsed += page?.documents?.length || 0;
      pageToken = page?.nextPageToken || '';
    } while (pageToken);
    return out;
  }

  /** Run a structured query on a top-level collection, or on one inside the document `parent` ("forms/abc"). */
  async runQuery(structuredQuery: Record<string, any>, parent = ''): Promise<FsDoc[]> {
    const rows = (await this.request(`${this.base}${parent && `/${parent}`}:runQuery`, {
      method: 'POST',
      body: JSON.stringify({ structuredQuery }),
    })) as any[];
    const out: FsDoc[] = [];
    for (const r of rows || []) {
      if (r.document) out.push({ id: idFromName(r.document.name), data: decodeFields(r.document.fields || {}) });
    }
    this.readsUsed += Math.max(out.length, 1);
    return out;
  }

  /** COUNT aggregation (about 1 read per 1,000 matching documents). */
  async count(structuredQuery: Record<string, any>, parent = ''): Promise<number> {
    const rows = (await this.request(`${this.base}${parent && `/${parent}`}:runAggregationQuery`, {
      method: 'POST',
      body: JSON.stringify({ structuredAggregationQuery: { structuredQuery, aggregations: [{ alias: 'n', count: {} }] } }),
    })) as any[];
    this.readsUsed += 1;
    const v = rows?.[0]?.result?.aggregateFields?.n;
    return Number(v?.integerValue ?? v?.doubleValue ?? 0);
  }

  /** One page of a collection (for long jobs that continue across runs). */
  async listPage(collectionId: string, pageSize: number, pageToken = '', fields?: string[]): Promise<{ docs: FsDoc[]; nextPageToken: string }> {
    const mask = fields?.length ? fields.map((f) => `&mask.fieldPaths=${encodeURIComponent(f)}`).join('') : '';
    const page = await this.request(
      `${this.base}/${collectionId}?pageSize=${pageSize}${mask}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`
    );
    const docs = (page?.documents || []).map((d: any) => ({ id: idFromName(d.name), data: decodeFields(d.fields || {}) }));
    this.readsUsed += docs.length;
    return { docs, nextPageToken: page?.nextPageToken || '' };
  }

  /** Create a document only if it doesn't exist. Returns false if it already existed. */
  async createIfMissing(path: string, data: Record<string, any>): Promise<boolean> {
    const token = await this.getToken();
    const res = await fetch(`${this.base}/${path}?currentDocument.exists=false`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: encodeFields(data) }),
    });
    if (res.ok) return true;
    const text = await res.text();
    if (res.status === 400 || res.status === 409 || text.includes('ALREADY_EXISTS') || text.includes('FAILED_PRECONDITION')) {
      return false;
    }
    throw new Error(`Firestore create failed (${res.status}): ${text}`);
  }

  /** Create or fully replace a document. */
  async setDoc(path: string, data: Record<string, any>): Promise<void> {
    await this.request(`${this.base}/${path}`, { method: 'PATCH', body: JSON.stringify({ fields: encodeFields(data) }) });
  }
}

/** Write builders for FirestoreRest.commit(). `name` comes from fs.name(path). */
export const W = {
  set: (name: string, data: Record<string, any>) => ({ update: { name, fields: encodeFields(data) } }),
  merge: (name: string, data: Record<string, any>) => ({
    update: { name, fields: encodeFields(data) },
    updateMask: { fieldPaths: Object.keys(data).map(quotePath) },
  }),
  increment: (name: string, fieldPath: string, by = 1) => ({
    transform: { document: name, fieldTransforms: [{ fieldPath, increment: encodeValue(by) }] },
  }),
  arrayRemove: (name: string, fieldPath: string, values: any[]) => ({
    transform: { document: name, fieldTransforms: [{ fieldPath, removeAllFromArray: { values: values.map(encodeValue) } }] },
  }),
};

/** Quote a single field name if it isn't a plain identifier (e.g. user IDs starting with a digit). */
export function quotePath(segment: string): string {
  // Firestore field paths escape backslashes and backticks with a backslash inside `...`.
  return /^[A-Za-z_][A-Za-z_0-9]*$/.test(segment) ? segment : '`' + segment.replace(/\\/g, '\\\\').replace(/`/g, '\\`') + '`';
}
