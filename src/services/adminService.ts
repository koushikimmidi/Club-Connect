import { userRepository } from '../repositories/userRepository';
import { auditRepository } from '../repositories/auditRepository';
import { clubOfficerRequestRepository } from '../repositories/clubOfficerRequestRepository';
import { clubRepository } from '../repositories/clubRepository';
import { UserRole, AuditLog, ClubOfficerRequest, RequestStatus, ClubRole } from '../types';
import { Timestamp, arrayUnion } from 'firebase/firestore';
import { normalizeClubCategory } from '../utils/clubCategories';
import { notificationService } from './notificationService';
import { directMessageService } from './directMessageService';
import { NotificationType } from '../types';

/** Tell the applicant the decision: a notification, plus the admin's note as a private message they can reply to. */
async function tellApplicant(adminId: string, studentId: string, clubName: string, approved: boolean, message?: string) {
    const note = (message || '').trim().slice(0, 1500);
    try {
        await notificationService.createNotification({
            userId: studentId,
            type: approved ? NotificationType.MEMBERSHIP_APPROVED : NotificationType.MEMBERSHIP_REJECTED,
            title: approved ? `You're now managing ${clubName}` : `Your application for ${clubName}`,
            message: note || (approved
                ? `Your application to manage ${clubName} was approved. Sign in again to open the Club Manager Portal.`
                : `Your application to manage ${clubName} was not approved this time.`),
            data: { link: note ? '/messages' : '/dashboard' },
        } as any);
    } catch (e) { console.warn('Could not notify applicant:', e); }
    if (note) {
        try { await directMessageService.sendMessage(adminId, studentId, note); }
        catch (e) { console.warn('Could not send the message:', e); }
    }
}

/**
 * Service for system-wide administrative tasks
 */
export class AdminService {
    /**
     * Change a user's role in the system
     */
    async changeUserRole(adminId: string, targetUserId: string, newRole: UserRole): Promise<void> {
        try {
            await userRepository.updateUser(targetUserId, { role: newRole });
            await auditRepository.logAction({
                userId: adminId,
                action: `CHANGE_ROLE_${newRole}`,
                resourceType: 'USER',
                resourceId: targetUserId,
                details: `Administrator ${adminId} changed role of user ${targetUserId} to ${newRole}`,
                timestamp: Timestamp.now(),
            });
        } catch (error) {
            console.error('Error changing user role:', error);
            throw new Error('Failed to update user role');
        }
    }

    /**
     * Get recent system audit logs
     */
    async getRecentSystemLogs(limit: number = 50): Promise<AuditLog[]> {
        return auditRepository.getRecentLogs(limit);
    }

    /**
     * Log a system-wide configuration change
     */
    async logConfigChange(adminId: string, settingName: string, details: string): Promise<void> {
        await auditRepository.logAction({
            userId: adminId,
            action: `CONFIG_CHANGE_${settingName}`,
            resourceType: 'SYSTEM',
            resourceId: 'GLOBAL_CONFIG',
            details,
            timestamp: Timestamp.now(),
        });
    }

    // ─── Club Officer Request Management ────────────────────────────────────

    /**
     * Get all pending club officer requests
     */
    async getPendingOfficerRequests(): Promise<ClubOfficerRequest[]> {
        return clubOfficerRequestRepository.getPendingRequests();
    }

    /**
     * Get all club officer requests (all statuses)
     */
    async getAllOfficerRequests(): Promise<ClubOfficerRequest[]> {
        return clubOfficerRequestRepository.getAllRequests();
    }

    /**
     * Approve a club officer request:
     * 1. Promotes the student to CLUB_OFFICER
     * 2. Marks the request as APPROVED
     * 3. Logs the action
     */
    async approveOfficerRequest(
        requestId: string,
        studentId: string,
        adminId: string,
        message?: string
    ): Promise<void> {
        try {
            // 1. Fetch the request to get the clubName
            const request = await clubOfficerRequestRepository.getRequestById(requestId);
            if (!request) throw new Error('Request not found');

            // 2. Promote user role in users collection
            await userRepository.updateUser(studentId, { role: UserRole.CLUB_OFFICER });

            // 3. Update the club document with the new managerId and add to members
            const allClubs = await clubRepository.getAllClubs();
            const targetName = request.clubName.trim().toLowerCase();
            const club = allClubs.find(c => c.name.trim().toLowerCase() === targetName);

            if (club) {
                // Update using any to support 'managerId' field and ensure they are in officerIds and memberIds arrays
                const updates: any = {
                    managerId: studentId,
                    officerIds: arrayUnion(studentId),
                    memberIds: arrayUnion(studentId)
                };
                updates[`memberRoles.${studentId}`] = ClubRole.PRESIDENT;
                await clubRepository.updateClub(club.clubId, updates);
                await userRepository.updateUser(studentId, { joinedClubs: arrayUnion(club.clubId) as any });
            } else {
                // Auto-create the club if it doesn't exist yet
                const created = await clubRepository.createClub({
                    name: request.clubName.trim(),
                    description: `Welcome to the ${request.clubName.trim()} club!`,
                    parentClubId: null,
                    officerIds: [studentId],
                    memberIds: [studentId],
                    managerId: studentId,
                    memberRoles: {
                        [studentId]: ClubRole.PRESIDENT
                    },
                    documentIds: [],
                    category: normalizeClubCategory(request.clubType),
                    createdAt: Timestamp.now()
                });
                await userRepository.updateUser(studentId, { joinedClubs: arrayUnion(created.clubId) as any });
            }

            // 4. Mark request approved
            await clubOfficerRequestRepository.updateRequestStatus(
                requestId,
                RequestStatus.APPROVED,
                adminId,
                message?.trim() ? message.trim().slice(0, 1500) : undefined
            );
            await tellApplicant(adminId, studentId, request.clubName.trim(), true, message);

            // 5. Audit log
            await auditRepository.logAction({
                userId: adminId,
                action: 'APPROVE_OFFICER_REQUEST',
                resourceType: 'USER',
                resourceId: studentId,
                details: `Admin ${adminId} approved club officer request ${requestId} for student ${studentId}. Linked to club: ${request.clubName}`,
                timestamp: Timestamp.now(),
            });
        } catch (error) {
            console.error('Error approving officer request:', error);
            throw new Error('Failed to approve club officer request');
        }
    }

    /**
     * Reject a club officer request:
     * 1. Marks the request as REJECTED (user stays STUDENT)
     * 2. Logs the action
     */
    async rejectOfficerRequest(
        requestId: string,
        studentId: string,
        adminId: string,
        notes?: string
    ): Promise<void> {
        try {
            // 1. Mark request rejected in the main collection
            await clubOfficerRequestRepository.updateRequestStatus(
                requestId,
                RequestStatus.REJECTED,
                adminId,
                notes?.trim() ? notes.trim().slice(0, 1500) : undefined
            );
            const req = await clubOfficerRequestRepository.getRequestById(requestId).catch(() => null);
            await tellApplicant(adminId, studentId, (req?.clubName || 'the club').trim(), false, notes);

            // 2. Audit log
            await auditRepository.logAction({
                userId: adminId,
                action: 'REJECT_OFFICER_REQUEST',
                resourceType: 'USER',
                resourceId: studentId,
                details: `Admin ${adminId} rejected club officer request ${requestId} for student ${studentId}`,
                timestamp: Timestamp.now(),
            });
        } catch (error) {
            console.error('Error rejecting officer request:', error);
            throw new Error('Failed to reject club officer request');
        }
    }
}

export const adminService = new AdminService();
