import {
  addDoc, collection, deleteDoc, deleteField, doc, limit, onSnapshot, orderBy, query, serverTimestamp, Timestamp, updateDoc,
} from 'firebase/firestore';
import { db } from './firebase';

/**
 * Club community chat: one live group chat per club, visible only to that club's members, officers and
 * admins (enforced by Firestore rules). Stored at clubChats/{clubId}/messages/{messageId}.
 * Officers can attach photos/videos/documents and pin messages; everyone can reply and react with emoji.
 */
export interface ChatAttachment {
  url: string;
  name: string;
  type: 'image' | 'video' | 'file';
  size: number;
}

export interface ChatReplyRef {
  id: string;
  senderName: string;
  text: string;
}

export interface ClubChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  text: string;
  kind: 'message' | 'announcement';
  createdAt: Timestamp | null;
  attachment?: ChatAttachment;
  replyTo?: ChatReplyRef;
  /** userId -> emoji */
  reactions?: Record<string, string>;
  pinned?: boolean;
  pinnedBy?: string;
  pinnedAt?: Timestamp;
}

const MAX_LEN = 2000;
const col = (clubId: string) => collection(db, 'clubChats', clubId, 'messages');
const ref = (clubId: string, id: string) => doc(db, 'clubChats', clubId, 'messages', id);

/** Live list of the latest messages (oldest first), up to `max`. */
export function subscribeClubChat(
  clubId: string,
  onUpdate: (messages: ClubChatMessage[]) => void,
  onError?: (e: Error) => void,
  max = 200,
): () => void {
  const q = query(col(clubId), orderBy('createdAt', 'desc'), limit(max));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => ({ ...(d.data() as Omit<ClubChatMessage, 'id'>), id: d.id }));
      onUpdate(list.reverse());
    },
    (e) => onError?.(e),
  );
}

/** Short preview of a message, used for reply quotes and pinned banners. */
export function previewOf(m: Pick<ClubChatMessage, 'text' | 'attachment'>): string {
  if (m.text) return m.text.slice(0, 200);
  if (m.attachment) return m.attachment.type === 'image' ? '📷 Photo' : m.attachment.type === 'video' ? '🎬 Video' : `📄 ${m.attachment.name}`;
  return '';
}

export async function sendClubChatMessage(
  clubId: string,
  sender: { userId: string; name: string; role: string },
  text: string,
  kind: 'message' | 'announcement' = 'message',
  extras: { attachment?: ChatAttachment; replyTo?: ClubChatMessage | null } = {},
): Promise<void> {
  const clean = text.trim().slice(0, MAX_LEN);
  if (!clean && !extras.attachment) return;
  const data: Record<string, unknown> = {
    senderId: sender.userId,
    senderName: sender.name.slice(0, 80),
    senderRole: sender.role,
    text: clean,
    kind,
    createdAt: serverTimestamp(),
  };
  if (extras.attachment) {
    const a = extras.attachment;
    data.attachment = { url: a.url, name: a.name.slice(0, 150), type: a.type, size: a.size || 0 };
  }
  if (extras.replyTo) {
    data.replyTo = { id: extras.replyTo.id, senderName: extras.replyTo.senderName.slice(0, 80), text: previewOf(extras.replyTo) };
  }
  await addDoc(col(clubId), data);
}

/** Set (or clear, when emoji is null / the same one again) my reaction on a message. */
export const reactToClubChatMessage = (clubId: string, messageId: string, userId: string, emoji: string | null) =>
  updateDoc(ref(clubId, messageId), { [`reactions.${userId}`]: emoji ? emoji : deleteField() });

/** Officers pin / unpin a message for everyone. */
export const pinClubChatMessage = (clubId: string, messageId: string, userId: string, pinned: boolean) =>
  updateDoc(ref(clubId, messageId), pinned
    ? { pinned: true, pinnedBy: userId, pinnedAt: serverTimestamp() }
    : { pinned: false, pinnedBy: deleteField(), pinnedAt: deleteField() });

/** Senders delete their own messages; club officers and admins can delete any (moderation). */
export const deleteClubChatMessage = (clubId: string, messageId: string) => deleteDoc(ref(clubId, messageId));
