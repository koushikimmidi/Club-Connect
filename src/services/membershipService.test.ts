import { Timestamp } from 'firebase/firestore';
import { membershipService } from './membershipService';
import { clubRepository } from '../repositories/clubRepository';
import { clubService } from './clubService';
import { Club, ClubRole } from '../types';
import { notificationService } from './notificationService';

// Mock dependencies
jest.mock('../repositories/clubRepository');
jest.mock('./clubService');
jest.mock('./notificationService', () => ({
  notificationService: {
    createNotification: jest.fn().mockResolvedValue({}),
  },
}));
jest.mock('../repositories/userRepository', () => ({
  userRepository: {
    getUserById: jest.fn().mockResolvedValue({
      profile: { firstName: 'Sarah', lastName: 'Johnson' },
    }),
  },
}));

describe('MembershipService', () => {
  const mockClub: Club = {
    clubId: 'club1',
    name: 'Test Club',
    description: 'A test club',
    parentClubId: null,
    officerIds: ['officer1'],
    memberIds: ['officer1'],
    memberRoles: { officer1: ClubRole.PRESIDENT },
    documentIds: [],
    managerId: null,
    category: 'Test Category',
    createdAt: Timestamp.now(),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('joinClub', () => {
    it('should add member to club directly and send notifications', async () => {
      (clubRepository.getClubById as jest.Mock).mockResolvedValue(mockClub);
      (clubService.addMember as jest.Mock).mockResolvedValue(undefined);

      await membershipService.joinClub('student1', 'club1');

      expect(clubRepository.getClubById).toHaveBeenCalledWith('club1');
      expect(clubService.addMember).toHaveBeenCalledWith('club1', 'student1', ClubRole.MEMBER);
      
      // Notifications verification
      expect(notificationService.createNotification).toHaveBeenCalledTimes(2);
      
      // 1. Welcome to student
      expect(notificationService.createNotification).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          userId: 'student1',
          title: 'Club Joined Successfully',
          message: expect.stringContaining('Welcome to Test Club!'),
        })
      );
      
      // 2. Alert to officer
      expect(notificationService.createNotification).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          userId: 'officer1',
          title: 'New Member Joined',
          message: expect.stringContaining('Sarah Johnson has joined Test Club.'),
        })
      );
    });

    it('should throw error if club not found', async () => {
      (clubRepository.getClubById as jest.Mock).mockResolvedValue(null);

      await expect(
        membershipService.joinClub('student1', 'club1')
      ).rejects.toThrow('Club not found');
    });

    it('should throw error if student is already a member', async () => {
      const clubWithStudent = {
        ...mockClub,
        memberIds: ['officer1', 'student1'],
      };
      (clubRepository.getClubById as jest.Mock).mockResolvedValue(clubWithStudent);

      await expect(
        membershipService.joinClub('student1', 'club1')
      ).rejects.toThrow('Student is already a member of this club');
    });
  });

  describe('leaveClub', () => {
    it('should remove member from club directly', async () => {
      const clubWithStudent = {
        ...mockClub,
        memberIds: ['officer1', 'student1'],
      };
      (clubRepository.getClubById as jest.Mock).mockResolvedValue(clubWithStudent);
      (clubService.removeMember as jest.Mock).mockResolvedValue(undefined);

      await membershipService.leaveClub('student1', 'club1');

      expect(clubRepository.getClubById).toHaveBeenCalledWith('club1');
      expect(clubService.removeMember).toHaveBeenCalledWith('club1', 'student1');
    });

    it('should throw error if club not found', async () => {
      (clubRepository.getClubById as jest.Mock).mockResolvedValue(null);

      await expect(
        membershipService.leaveClub('student1', 'club1')
      ).rejects.toThrow('Club not found');
    });

    it('should throw error if student is not a member of the club', async () => {
      (clubRepository.getClubById as jest.Mock).mockResolvedValue(mockClub);

      await expect(
        membershipService.leaveClub('student1', 'club1')
      ).rejects.toThrow('Student is not a member of this club');
    });
  });
});
