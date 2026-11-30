import { Timestamp, addDoc, collection, deleteDoc, doc, getDocs, limit, query, updateDoc, where } from 'firebase/firestore';
import { db } from './firebase';
import { NotificationType } from '../types';
import { notificationService } from './notificationService';
import { audit } from '../repositories/auditRepository';

/**
 * Reports + admin moderation queue for messages and discussion posts.
 * Students report; admins review, remove the content and/or dismiss.
 */

export type ReportTargetType = 'MESSAGE' | 'FORUM_THREAD' | 'FORUM_REPLY' | 'USER';
export type ReportStatus = 'OPEN' | 'RESOLVED' | 'DISMISSED';

export interface Report {
  reportId: string;
  reporterId: string;
  targetType: ReportTargetType;
  targetId: string;
  targetUserId: string;
  reason: string;
  snippet: string;
  clubId?: string;
  status: ReportStatus;
  createdAt: Timestamp;
  resolvedBy?: string;
  resolvedAt?: Timestamp;
  resolution?: string;
}

const COLLECTION = 'reports';
const collectionFor: Record<Exclude<ReportTargetType, 'USER'>, string> = {
  MESSAGE: 'directMessages',
  FORUM_THREAD: 'forumThreads',
  FORUM_REPLY: 'forumReplies',
};

export const REPORT_REASONS = ['Harassment or bullying', 'Spam', 'Hate or abusive language', 'Inappropriate content', 'Other'];

export class ModerationService {
  async report(params: {
    reporterId: string;
    targetType: ReportTargetType;
    targetId: string;
    targetUserId: string;
    reason: string;
    snippet?: string;
    clubId?: string;
  }): Promise<void> {
    await addDoc(collection(db, COLLECTION), {
      reporterId: params.reporterId,
      targetType: params.targetType,
      targetId: params.targetId,
      targetUserId: params.targetUserId,
      reason: params.reason.slice(0, 300),
      snippet: (params.snippet || '').slice(0, 300),
      ...(params.clubId ? { clubId: params.clubId } : {}),
      status: 'OPEN',
      createdAt: Timestamp.now(),
    });
  }

  async getOpenReports(max = 50): Promise<Report[]> {
    // Filter only (no composite index needed); oldest first, sorted here.
    const snap = await getDocs(query(collection(db, COLLECTION), where('status', '==', 'OPEN'), limit(max)));
    const ms = (t: any) => (t?.toMillis ? t.toMillis() : 0);
    return snap.docs.map((d) => ({ ...d.data(), reportId: d.id } as Report)).sort((a: any, b: any) => ms(a.createdAt) - ms(b.createdAt));
  }

  /** Admin: remove the reported content and close the report. */
  async removeContent(report: Report, adminId: string): Promise<void> {
    if (report.targetType !== 'USER') {
      try {
        await deleteDoc(doc(db, collectionFor[report.targetType], report.targetId));
      } catch (e) {
        console.warn('Content may already be gone:', e);
      }
    }
    await this.close(report, adminId, 'RESOLVED', 'Content removed');
    audit('CONTENT_REMOVED', 'USER', report.targetUserId, `Removed ${report.targetType.toLowerCase()} reported for ${report.reason}`);
    notificationService
      .createNotification({
        userId: report.targetUserId,
        type: NotificationType.ANNOUNCEMENT,
        title: 'Content removed',
        message: `Something you posted was removed by a moderator for: ${report.reason}. Please follow the community guidelines.`,
        data: { reportId: report.reportId },
      })
      .catch(() => undefined);
  }

  async dismiss(report: Report, adminId: string): Promise<void> {
    await this.close(report, adminId, 'DISMISSED', 'No action needed');
    audit('REPORT_DISMISSED', 'USER', report.targetUserId, `Dismissed report (${report.reason})`);
  }

  private async close(report: Report, adminId: string, status: ReportStatus, resolution: string) {
    await updateDoc(doc(db, COLLECTION, report.reportId), {
      status,
      resolution,
      resolvedBy: adminId,
      resolvedAt: Timestamp.now(),
    });
  }
}

export const moderationService = new ModerationService();
