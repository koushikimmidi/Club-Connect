/// <reference types="vite/client" />
import { auth } from './firebase';

const WORKER_URL = (import.meta.env.VITE_WORKER_URL as string | undefined)?.replace(/\/$/, '');

export const isWorkerConfigured = () => !!WORKER_URL;

/** Admin: run a scheduled Worker job now ('nightly' | 'certificates' | 'tick' | 'catalog'). */
export async function runWorkerJob(job: 'nightly' | 'certificates' | 'tick' | 'catalog'): Promise<any> {
  if (!WORKER_URL) throw new Error('The Cloudflare Worker is not configured (VITE_WORKER_URL).');
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in.');
  const res = await fetch(`${WORKER_URL}/admin/run`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ job }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Job failed (${res.status})`);
  return data.result;
}
