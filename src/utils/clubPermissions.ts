import { Club, ClubRole } from '../types';

/**
 * Club roles and what they may do in the Club Manager Portal. The same rules are enforced in
 * firestore.rules (canManageClubEvents, isClubLeader, canInvite, club update rules).
 *
 *   President (or club manager) : publishes events, engagements and venue requests directly; approves
 *                                 requests from the other officers; can invite every role
 *   Vice President              : invites Secretary / Treasurer / Members; events, engagements and venue
 *                                 requests go to the President for approval
 *   Secretary, Treasurer        : take attendance, edit events, club documents; their events, engagements
 *                                 and venue requests go to the President for approval
 *   Member                      : student portal only
 */
export const OFFICER_ROLES: ClubRole[] = [ClubRole.PRESIDENT, ClubRole.VICE_PRESIDENT, ClubRole.SECRETARY, ClubRole.TREASURER];
export const EVENT_CREATOR_ROLES: ClubRole[] = [ClubRole.PRESIDENT];

export const ROLE_LABELS: Record<string, string> = {
  [ClubRole.PRESIDENT]: 'President',
  [ClubRole.VICE_PRESIDENT]: 'Vice President',
  [ClubRole.SECRETARY]: 'Secretary',
  [ClubRole.TREASURER]: 'Treasurer',
  [ClubRole.MEMBER]: 'Member',
};

/** The user's role in a club (the club manager counts as President). */
export function clubRoleOf(club: Club | null | undefined, userId: string | undefined): ClubRole | null {
  if (!club || !userId) return null;
  if (club.managerId === userId) return ClubRole.PRESIDENT;
  return (club.memberRoles?.[userId] as ClubRole) || null;
}

export function canCreateEvents(club: Club | null | undefined, userId: string | undefined, isAdmin: boolean): boolean {
  if (isAdmin) return true;
  const role = clubRoleOf(club, userId);
  return !!role && EVENT_CREATOR_ROLES.includes(role);
}

/** President / club manager / admin: publishes directly and approves other officers' requests. */
export function isClubLeader(club: Club | null | undefined, userId: string | undefined, isAdmin: boolean): boolean {
  return isAdmin || clubRoleOf(club, userId) === ClubRole.PRESIDENT;
}

/** Other officers (VP, Secretary, Treasurer): their events, engagements and venue requests need the President's approval. */
export function needsPresidentApproval(club: Club | null | undefined, userId: string | undefined, isAdmin: boolean): boolean {
  if (isClubLeader(club, userId, isAdmin)) return false;
  const role = clubRoleOf(club, userId);
  return !!role && OFFICER_ROLES.includes(role);
}

/** Roles this user may invite people to (empty = may not invite). */
export function invitableRoles(club: Club | null | undefined, userId: string | undefined, isAdmin: boolean): ClubRole[] {
  const role = isAdmin ? ClubRole.PRESIDENT : clubRoleOf(club, userId);
  if (role === ClubRole.PRESIDENT) return [ClubRole.VICE_PRESIDENT, ClubRole.SECRETARY, ClubRole.TREASURER, ClubRole.MEMBER];
  if (role === ClubRole.VICE_PRESIDENT) return [ClubRole.SECRETARY, ClubRole.TREASURER, ClubRole.MEMBER];
  return [];
}

export const EVENT_CREATOR_MESSAGE = 'Only club officers can create events.';
export const APPROVAL_MESSAGE = 'You are not the club President, so this will be sent to the President for approval before it is published.';
