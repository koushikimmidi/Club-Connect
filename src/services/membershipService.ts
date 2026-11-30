import { ClubRole, NotificationType } from '../types';
import { clubRepository } from '../repositories/clubRepository';
import { clubService } from './clubService';
import { notificationService } from './notificationService';

/**
 * Service for managing student club memberships directly
 */
export class MembershipService {
  /**
   * Instantly join a club for a student
   * 
   * @param studentId - ID of the student
   * @param clubId - ID of the club to join
   * @returns Promise<void>
   */
  async joinClub(studentId: string, clubId: string): Promise<void> {
    // Verify club exists
    const club = await clubRepository.getClubById(clubId);
    if (!club) {
      throw new Error('Club not found');
    }

    // Check if student is already a member
    if (club.memberIds.includes(studentId)) {
      throw new Error('Student is already a member of this club');
    }

    // Add student to club with MEMBER role (this handles memberships, users, and clubs collection updates)
    await clubService.addMember(clubId, studentId, ClubRole.MEMBER);

    // Get student name for notification
    let studentName = 'A student';
    try {
      const { userRepository } = await import('../repositories/userRepository');
      const student = await userRepository.getUserById(studentId);
      if (student) {
        studentName = `${student.profile.firstName} ${student.profile.lastName}`.trim() || 'A student';
      }
    } catch (err) {
      console.error('Error fetching student details for notification:', err);
    }

    // Send welcome notification to student
    await this.sendNotification(
      studentId,
      NotificationType.MEMBERSHIP_APPROVED,
      'Club Joined Successfully',
      `Welcome to ${club.name}! You are now a member.`,
      { clubId, clubName: club.name }
    );

    // Send announcement to all club officers
    if (club.officerIds && club.officerIds.length > 0) {
      await Promise.all(
        club.officerIds.map(officerId =>
          this.sendNotification(
            officerId,
            NotificationType.ANNOUNCEMENT,
            'New Member Joined',
            `${studentName} has joined ${club.name}.`,
            { clubId, clubName: club.name, studentId }
          )
        )
      );
    }
  }

  /**
   * Leave a club
   * 
   * @param studentId - ID of the student leaving the club
   * @param clubId - ID of the club
   * @returns Promise<void>
   */
  async leaveClub(studentId: string, clubId: string): Promise<void> {
    // Verify club exists
    const club = await clubRepository.getClubById(clubId);
    if (!club) {
      throw new Error('Club not found');
    }

    // Check if student is a member
    if (!club.memberIds.includes(studentId)) {
      throw new Error('Student is not a member of this club');
    }

    // Remove member (handles memberships, users, and clubs collection updates)
    await clubService.removeMember(clubId, studentId);
  }

  /**
   * Send a notification to a user
   */
  private async sendNotification(
    userId: string,
    type: NotificationType,
    title: string,
    message: string,
    data?: Record<string, string>
  ): Promise<void> {
    try {
      await notificationService.createNotification({
        userId,
        type,
        title,
        message,
        data,
      });
    } catch (error) {
      console.error(`Failed to send membership notification to user ${userId}:`, error);
    }
  }
}

export const membershipService = new MembershipService();
