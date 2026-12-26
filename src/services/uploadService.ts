/// <reference types="vite/client" />
/**
 * File uploads via Cloudinary's free plan (Firebase Cloud Storage is not available on Spark).
 *
 * Two modes:
 *  1. Signed (recommended): VITE_WORKER_URL is set. The Cloudflare Worker checks the user's
 *     Firebase login and signs the upload with the Cloudinary API secret (kept in the Worker).
 *  2. Unsigned (quick start): VITE_CLOUDINARY_UPLOAD_PRESET is set to an *unsigned* preset.
 *     Restrict that preset in the Cloudinary console (allowed formats, max size, folder).
 *
 * Images are resized and compressed in the browser before upload to save free-plan quota.
 */
import { auth } from './firebase';

const CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME as string | undefined;
const UNSIGNED_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET as string | undefined;
const WORKER_URL = (import.meta.env.VITE_WORKER_URL as string | undefined)?.replace(/\/$/, '');

/** Cloudinary's free plan refuses single files over 10 MB, so bigger documents are uploaded in parts. */
const CLOUDINARY_FILE_LIMIT = 10 * 1024 * 1024;
const PART_BYTES = 9 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_SOURCE_BYTES = 40 * 1024 * 1024;
const MANIFEST_SUFFIX = '.ccparts.json';

export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadError';
  }
}

export interface UploadResult {
  url: string;
  publicId: string;
  bytes: number;
  format?: string;
}

export function isUploadConfigured(): boolean {
  return !!CLOUD_NAME && (!!WORKER_URL || !!UNSIGNED_PRESET);
}

/** Resize + compress an image in the browser. Returns a JPEG/WebP blob. */
export async function compressImage(
  file: Blob,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<Blob> {
  const { maxDimension = 1280, quality = 0.8 } = options;
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') return file;
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file;

  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close?.();
    const type = 'image/webp';
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file; // fall back to original if the browser can't decode it
  }
}

async function getSignedParams(folder: string, resourceType: string, manifest = false): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) throw new UploadError('Please sign in to upload files.');
  const token = await user.getIdToken();
  const res = await fetch(`${WORKER_URL}/upload/sign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ folder, resourceType, ...(manifest ? { manifest: true } : {}) }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new UploadError(data?.error || 'Upload not allowed.');
  }
  return res.json();
}

async function uploadToCloudinary(
  file: Blob,
  folder: string,
  resourceType: 'image' | 'raw' | 'video' | 'auto',
  fileName?: string,
  manifest = false
): Promise<UploadResult> {
  if (!isUploadConfigured()) {
    throw new UploadError(
      'File uploads are not configured. Set VITE_CLOUDINARY_CLOUD_NAME and VITE_WORKER_URL (or VITE_CLOUDINARY_UPLOAD_PRESET).'
    );
  }
  const form = new FormData();
  form.append('file', file, fileName);
  form.append('folder', folder);

  if (WORKER_URL) {
    const signed = await getSignedParams(folder, resourceType, manifest);
    Object.entries(signed).forEach(([k, v]) => {
      if (k !== 'folder') form.append(k, v);
    });
  } else {
    form.append('upload_preset', UNSIGNED_PRESET!);
  }

  const res = await fetch(`https://api.cloudinary.com/v1_1/${CLOUD_NAME}/${resourceType}/upload`, {
    method: 'POST',
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new UploadError(data?.error?.message || 'Upload failed. Please try again.');
  }
  return {
    url: data.secure_url,
    publicId: data.public_id,
    bytes: data.bytes,
    format: data.format,
  };
}

/**
 * Upload an image (avatar, club logo, gallery photo). Compressed before upload.
 * @param folder e.g. `users/{uid}`, `clubs/{clubId}`, `clubs/{clubId}/gallery`
 */
export async function uploadImage(
  file: Blob,
  folder: string,
  options: { maxDimension?: number; quality?: number } = {}
): Promise<UploadResult> {
  if (file.type && !file.type.startsWith('image/')) {
    throw new UploadError('Please choose an image file.');
  }
  if (file.size > MAX_IMAGE_SOURCE_BYTES) {
    throw new UploadError('Image is too large (max 40 MB).');
  }
  let compressed = await compressImage(file, options);
  // Very large photos: shrink harder until they fit Cloudinary's 10 MB limit.
  if (compressed.size > CLOUDINARY_FILE_LIMIT) compressed = await compressImage(file, { maxDimension: 2400, quality: 0.75 });
  if (compressed.size > CLOUDINARY_FILE_LIMIT) compressed = await compressImage(file, { maxDimension: 1600, quality: 0.7 });
  if (compressed.size > CLOUDINARY_FILE_LIMIT) throw new UploadError('This photo is too large to upload, even after compressing it.');
  return uploadToCloudinary(compressed, folder, 'image');
}

/** Upload a document (PDF, DOCX, etc.). `keepOriginal` stores photos and scans untouched instead of shrinking them. */
export async function uploadDocument(file: File, folder: string, options: { keepOriginal?: boolean } = {}): Promise<UploadResult> {
  if (file.size > MAX_DOCUMENT_BYTES) {
    throw new UploadError('File is too large (max 100 MB).');
  }
  if (file.type.startsWith('image/') && !options.keepOriginal) return uploadImage(file, folder);
  if (file.size <= CLOUDINARY_FILE_LIMIT) return uploadToCloudinary(file, folder, 'raw', file.name);
  return uploadInParts(file, folder);
}

/**
 * Big documents: upload 9 MB parts, then a small manifest listing them. The manifest's URL is what gets
 * saved; opening it goes through the Worker, which joins the parts back into the original file.
 */
async function uploadInParts(file: File, folder: string): Promise<UploadResult> {
  if (!WORKER_URL) throw new UploadError('Files over 10 MB need the ClubConnect Worker to be configured.');
  const safe = file.name.replace(/[^\w.-]+/g, '_').slice(-80) || 'file';
  const parts: string[] = [];
  for (let i = 0, n = 1; i < file.size; i += PART_BYTES, n++) {
    const up = await uploadToCloudinary(file.slice(i, i + PART_BYTES), folder, 'raw', `${safe}.part${n}`);
    parts.push(up.url);
  }
  const manifest = new Blob([JSON.stringify({ v: 1, name: file.name, type: file.type || 'application/octet-stream', size: file.size, parts })], { type: 'application/json' });
  const res = await uploadToCloudinary(manifest, folder, 'raw', `${safe}${MANIFEST_SUFFIX}`, true);
  if (!res.url.endsWith(MANIFEST_SUFFIX)) throw new UploadError('Upload failed. Please try again.');
  return { ...res, bytes: file.size };
}

/** Image/video/document by MIME type, or by extension when the browser doesn't report a type. */
export function fileKind(file: File): 'image' | 'video' | 'file' {
  const t = file.type || '';
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('video/')) return 'video';
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp'].includes(ext)) return 'image';
  if (['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', '3gp'].includes(ext)) return 'video';
  return 'file';
}

/** Largest file accepted for each kind (photos are compressed; documents over 10 MB go up in parts). */
export const maxBytesFor = (kind: 'image' | 'video' | 'file') => (kind === 'video' ? MAX_VIDEO_BYTES : kind === 'image' ? MAX_IMAGE_SOURCE_BYTES : MAX_DOCUMENT_BYTES);

/** True only for real Cloudinary delivery URLs (checks the hostname, not just the text). */
function isCloudinaryUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
}

/** Thumbnail URL helper: Cloudinary resizes on the fly from the CDN (no extra uploads). */
export function cloudinaryThumb(url: string, width = 300): string {
  if (!url || !isCloudinaryUrl(url) || !url.includes('/upload/')) return url;
  return url.replace('/upload/', `/upload/c_fill,w_${width},q_auto,f_auto/`);
}

export const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // Cloudinary free plan video limit

/** Chat attachment: photos are compressed, videos go to Cloudinary video storage, anything else as a raw file. */
export async function uploadMedia(file: File, folder: string): Promise<UploadResult & { kind: 'image' | 'video' | 'file' }> {
  const kind = fileKind(file);
  if (kind === 'image') return { ...(await uploadImage(file, folder)), kind: 'image' };
  if (kind === 'video') {
    if (file.size > MAX_VIDEO_BYTES) throw new UploadError('Videos must be 100 MB or smaller.');
    return { ...(await uploadToCloudinary(file, folder, 'video', file.name)), kind: 'video' };
  }
  return { ...(await uploadDocument(file, folder)), kind: 'file' };
}

/** Files Cloudinary may refuse to serve publicly (free accounts block PDF/ZIP delivery by default). */
const needsSignedLink = (url: string) => url.endsWith(MANIFEST_SUFFIX)
  || /^https:\/\/res\.cloudinary\.com\/[^/]+\/raw\/upload\//.test(url)
  || /^https:\/\/res\.cloudinary\.com\/[^?#]+\.(pdf|zip)(\?|$)/i.test(url);

/**
 * Open an uploaded file in a new tab. PDFs and other documents go through a short-lived signed link from
 * the Worker so they always open; photos/videos open directly.
 */
export async function openFile(url: string): Promise<void> {
  if (!url) return;
  if (!WORKER_URL || !needsSignedLink(url)) { window.open(url, '_blank', 'noopener'); return; }
  // Open the tab right away (inside the click) so pop-up blockers allow it, then point it at the file.
  const tab = window.open('', '_blank');
  try {
    const user = auth.currentUser;
    if (!user) throw new UploadError('Please sign in to open files.');
    const res = await fetch(`${WORKER_URL}/files/open`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
      body: JSON.stringify({ url }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.url) throw new UploadError(data?.error || 'Could not open this file.');
    if (tab) tab.location.href = data.url; else window.location.href = data.url;
  } catch (e) {
    if (tab) tab.close();
    throw e;
  }
}

/** onClick for a file link: opens it with openFile and reports problems. Keep the href as a fallback. */
export const fileClick = (url: string, onError: (msg: string) => void = (m) => window.alert(m)) =>
  (e: { preventDefault: () => void }) => {
    e.preventDefault();
    openFile(url).catch((err: any) => onError(err?.message || 'Could not open this file.'));
  };
