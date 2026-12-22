import { Timestamp } from 'firebase/firestore';
export { Timestamp };

export enum UserRole {
  STUDENT = 'STUDENT',
  CLUB_OFFICER = 'CLUB_OFFICER',
  ADMINISTRATOR = 'ADMINISTRATOR',
}

export enum ClubRole {
  PRESIDENT = 'PRESIDENT',
  VICE_PRESIDENT = 'VICE_PRESIDENT',
  SECRETARY = 'SECRETARY',
  TREASURER = 'TREASURER',
  MEMBER = 'MEMBER',
}

export enum EventType {
  WORKSHOP = 'WORKSHOP',
  HACKATHON = 'HACKATHON',
  SEMINAR = 'SEMINAR',
  SOCIAL_GATHERING = 'SOCIAL_GATHERING',
  MEETING = 'MEETING',
  COMPETITION = 'COMPETITION',
}

export enum EventStatus {
  ACTIVE = 'ACTIVE',
  CANCELLED = 'CANCELLED',
  COMPLETED = 'COMPLETED',
}

export enum RSVPStatus {
  CONFIRMED = 'CONFIRMED',
  WAITLISTED = 'WAITLISTED',
  CANCELLED = 'CANCELLED',
}

export enum NotificationType {
  EVENT_CREATED = 'EVENT_CREATED',
  EVENT_UPDATED = 'EVENT_UPDATED',
  EVENT_CANCELLED = 'EVENT_CANCELLED',
  EVENT_REMINDER_24H = 'EVENT_REMINDER_24H',
  EVENT_REMINDER_1H = 'EVENT_REMINDER_1H',
  MEMBERSHIP_APPROVED = 'MEMBERSHIP_APPROVED',
  MEMBERSHIP_REJECTED = 'MEMBERSHIP_REJECTED',
  WAITLIST_SPOT_AVAILABLE = 'WAITLIST_SPOT_AVAILABLE',
  BADGE_EARNED = 'BADGE_EARNED',
  ANNOUNCEMENT = 'ANNOUNCEMENT',
}

export interface UserProfile {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber?: string;
  interests?: string[];
  major?: string;
  branch?: string;
  collegeId?: string;
  bio?: string;
  photoUrl?: string;
}

export interface NotificationPreferences {
  emailNotifications: boolean;
  pushNotifications: boolean;
  eventReminders: boolean;
  clubAnnouncements: boolean;
  certificateIssued?: boolean;
  badgeEarned?: boolean;
  leaderboardUpdates?: boolean;
}

export interface PrivacySettings {
  showProfileInLeaderboard: boolean;
  showBadgesPublicly: boolean;
  showEventParticipation: boolean;
}

export interface User {
  userId: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  profile: UserProfile;
  preferences: NotificationPreferences;
  privacySettings?: PrivacySettings;
  displayName?: string;
  photoURL?: string;
  joinedClubs?: string[];
  createdAt: Timestamp;
  lastLogin: Timestamp;
}

export interface PastEventGalleryItem {
  id: string;
  title: string;
  /** Cover photo shown on the club page. */
  imageUrl: string;
  /** Extra photos from the event, shown in the event's gallery. */
  photos?: string[];
  date?: string;
  description?: string;
}

export interface ClubHighlight {
  id: string;
  label: string;
  value: string;
  icon?: string;
}

export interface ClubFaq {
  id: string;
  question: string;
  answer: string;
}

export interface ClubShowcase {
  bannerUrl?: string;
  tagline?: string;
  aboutRichText?: string;
  whyJoinUs?: string[];
  highlights?: ClubHighlight[];
  pastEventsGallery?: PastEventGalleryItem[];
  socialLinks?: {
    instagram?: string;
    linkedin?: string;
    website?: string;
    discord?: string;
    email?: string;
  };
  faqs?: ClubFaq[];
}

export interface Club {
  clubId: string;
  name: string;
  description: string;
  /** Club logo URL set by the club manager in Settings. */
  logo?: string;
  photoUrl?: string;
  parentClubId: string | null;
  officerIds: string[];
  memberIds: string[];
  managerId: string | null;
  memberRoles: Record<string, ClubRole>;
  documentIds: string[];
  category: string;
  membersCount?: number;
  createdAt: Timestamp;
  showcase?: ClubShowcase;
}

export interface Event {
  eventId: string;
  clubId: string;
  name: string;
  description: string;
  type: EventType;
  startTime: Timestamp;
  endTime: Timestamp;
  venueId: string;
  capacity: number;
  registeredCount: number;
  tags: string[];
  status: EventStatus;
  location: string;
  qrCodeData: string;
  createdAt: Timestamp;
  // Extended fields
  imageUrl?: string;
  registrationDeadline?: Timestamp;
  clubName?: string;
  /** One-line "why attend" written by AI when the event is created (shown in recommendations). */
  pitch?: string;
  /** Venue approval: NONE (no venue booked), PENDING (awaiting admin), APPROVED, REJECTED. Only admins approve. */
  venueStatus?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  /** Name of the venue that was requested (shown while pending / after rejection). */
  requestedVenueName?: string;
  /** Set when an officer saves (finalises) attendance. */
  attendanceSavedAt?: Timestamp;
  /** 'CALENDAR_PDF' when added from the yearly activities calendar (deadline and venue decided later). */
  scheduleSource?: 'CALENDAR_PDF';
}

export interface RSVP {
  rsvpId: string;
  eventId: string;
  studentId: string;
  status: RSVPStatus;
  waitlistPosition: number;
  registeredAt: Timestamp;
}

export interface Venue {
  venueId: string;
  name: string;
  location: string;
  capacity: number;
  equipment: string[];
  features: string[];
  isAvailable: boolean;
}

export interface AttendanceRecord {
  attendanceId: string;
  eventId: string;
  studentId: string;
  timestamp: Timestamp;
  method: 'QR_CODE' | 'MANUAL';
  recordedBy?: string; // Optional metadata for who recorded it
}

export interface Notification {
  notificationId: string;
  userId: string;
  type: NotificationType;
  title: string;
  message: string;
  data: Record<string, string>;
  isRead: boolean;
  createdAt: Timestamp;
  deliveredAt?: Timestamp;
  retryCount: number;
}

export interface Certificate {
  certificateId: string;
  studentId: string;
  eventId: string;
  studentName: string;
  eventName: string;
  eventDate: Timestamp;
  organizerSignature: string;
  templateId?: string;
  /** Legacy: PDFs are now drawn in the browser from the template, so this is usually ''. */
  pdfUrl: string;
  generatedAt: Timestamp;
  clubName?: string;
  /** Short code printed on the certificate; anyone can verify it at /verify/{certificateId}. */
  verificationCode?: string;
}

export interface Badge {
  badgeId: string;
  name: string;
  description: string;
  type: BadgeType;
  requiredCount: number;
  iconUrl: string;
}

export enum BadgeType {
  ATTENDANCE_MILESTONE = 'ATTENDANCE_MILESTONE',
  CLUB_PARTICIPATION = 'CLUB_PARTICIPATION',
  EVENT_ORGANIZATION = 'EVENT_ORGANIZATION',
  FEEDBACK_CONTRIBUTOR = 'FEEDBACK_CONTRIBUTOR',
}

export interface UserBadge {
  userBadgeId: string;
  userId: string;
  badgeId: string;
  earnedAt: Timestamp;
}

export enum RequestStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
}

export interface ClubOfficerRequest {
  requestId: string;
  studentId: string;
  studentName: string;
  email: string;
  clubName: string;
  /** Type chosen at sign-up (Academic, Cultural, Technical, ...). */
  clubType?: string;
  status: RequestStatus;
  requestedAt: Timestamp;
  processedAt?: Timestamp;
  processedBy?: string;
  notes?: string;
}

export enum BookingStatus {
  PENDING = 'PENDING',     // requested by an officer, waiting for admin approval
  CONFIRMED = 'CONFIRMED', // approved by an admin
  REJECTED = 'REJECTED',   // declined by an admin
  CANCELLED = 'CANCELLED', // withdrawn by the requester
}

export interface Booking {
  bookingId: string;
  venueId: string;
  eventId: string;
  startTime: Timestamp;
  endTime: Timestamp;
  status: BookingStatus;
  createdAt: Timestamp;
  // Approval workflow
  requestedBy?: string;
  clubId?: string;
  title?: string;          // event / meeting name shown to admins
  expectedAttendees?: number;
  reviewedBy?: string;
  reviewedAt?: Timestamp;
  reviewNote?: string;
  /** EVENT (venue for an event) or CLUB (club meeting requested from Club Details). */
  kind?: 'EVENT' | 'CLUB';
  /** Slot-lock documents reserving this booking (venueLocks/{venueId}_{slot}). */
  slotKeys?: string[];
}

/** Role invitation (Club Details → Assign roles). Document ID: `${clubId}_${studentId}`. */
export interface ClubInvite {
  inviteId: string;
  clubId: string;
  clubName: string;
  studentId: string;
  studentEmail: string;
  studentName: string;
  collegeId: string;
  role: ClubRole;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED';
  invitedBy: string;
  invitedByName: string;
  createdAt: Timestamp;
  respondedAt?: Timestamp | null;
  emailSentAt?: Timestamp | null;
}

export interface VenueConflict {
  conflictId: string;
  conflictingBookingIds: string[];
  detectedAt: Timestamp;
  resolution?: string;
}

export interface QRCode {
  qrCodeId: string;
  eventId: string;
  qrCodeData: string;
  generatedAt: Timestamp;
  expiresAt: Timestamp;
  isActive: boolean;
}

export interface ForumThread {
  threadId: string;
  clubId: string;
  authorId: string;
  title: string;
  content: string;
  isPinned: boolean;
  replyIds: string[];
  createdAt: Timestamp;
  lastActivityAt: Timestamp;
}

export interface ForumReply {
  replyId: string;
  threadId: string;
  authorId: string;
  content: string;
  createdAt: Timestamp;
}

export interface DirectMessage {
  messageId: string;
  senderId: string;
  recipientId: string;
  participants?: string[];
  clubId?: string;
  content: string;
  isRead: boolean;
  readAt?: Timestamp;
  messageType?: 'text' | 'announcement' | 'template';
  isPinned?: boolean;
  isUnsent?: boolean;
  reactions?: Record<string, string[]>;
  deletedFor?: string[];
  sentAt: Timestamp;
}

export interface BlockedUser {
  blockId: string;
  blockerId: string;
  blockedUserId: string;
  blockedAt: Timestamp;
}

export interface FeedbackQuestion {
  questionId: string;
  questionText: string;
  questionType: 'text' | 'rating' | 'multiple_choice';
  options?: string[];
  required: boolean;
}

export interface FeedbackForm {
  formId: string;
  eventId: string;
  questions: FeedbackQuestion[];
  createdAt: Timestamp;
}

export interface FeedbackResponse {
  responseId: string;
  formId: string;
  studentId: string;
  answers: Record<string, string>;
  overallRating: number;
  submittedAt: Timestamp;
}

export interface CertificateTemplate {
  templateId: string;
  name: string;
  templateContent: string;
  placeholders: Record<string, string>;
  // Designer fields (admin)
  title?: string;           // e.g. "Certificate of Participation"
  body?: string;            // with {studentName} {eventName} {clubName} {eventDate}
  signatoryName?: string;
  signatoryTitle?: string;
  institutionName?: string;
  accentColor?: string;     // hex, e.g. "#6b0f1a"
  /** Second colour used by some styles (ribbons, corners). */
  secondaryColor?: string;
  /** Layout: classic frame, modern side band, elegant gold corners, minimal. */
  style?: 'classic' | 'modern' | 'elegant' | 'minimal';
  /** Set on a club's own template (`certificateTemplates/club_{clubId}`). */
  clubId?: string;
  /** Club templates: when false, the nightly job leaves issuing to the club manager. */
  autoIssue?: boolean;
  updatedAt?: Timestamp;
}

export interface ClubDocument {
  documentId: string;
  clubId: string;
  title: string;
  fileUrl: string;
  uploadedBy: string;
  uploadedAt: Timestamp;
  // File details stored with the record (no Storage metadata lookup needed)
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  publicId?: string;
  /** The completed event these resources belong to (shown grouped by event to students). */
  eventId?: string;
  eventName?: string;
  eventDate?: Timestamp;
  note?: string;
}

export interface ClubAnnouncement {
  announcementId: string;
  clubId: string;
  title: string;
  content: string;
  authorId: string;
  createdAt: Timestamp;
}

export interface LeaderboardEntry {
  userId: string;
  userName: string;
  participationScore: number;
  rank: number;
}

export interface EventAnalytics {
  eventId: string;
  rsvpCount: number;
  attendanceCount: number;
  attendanceRate: number;
  noShowRate: number;
  averageRating?: number;
  feedbackSummary: Record<string, number>;
}

export interface ClubAnalytics {
  clubId: string;
  totalEvents: number;
  totalAttendance: number;
  totalRSVPs: number;
  averageAttendanceRate: number;
  averageClubRating?: number;
  eventBreakdown: EventAnalytics[];
}

export interface SearchFilter {
  query: string;
  category?: string;
  dateFrom?: Date;
  dateTo?: Date;
  location?: string;
  tags?: string[];
}

export interface AuditLog {
  logId: string;
  userId: string;
  action: string;
  resourceType: 'CLUB' | 'EVENT' | 'USER' | 'SYSTEM';
  resourceId: string;
  details: string;
  timestamp: Timestamp;
}

export interface SearchResult<T> {
  items: T[];
  totalCount: number;
  currentPage: number;
  totalPages: number;
}

// ─── Engagement Types ───────────────────────────────────────────────────────

export enum EngagementType {
  SURVEY = 'SURVEY',
  POLL = 'POLL',
  CHALLENGE = 'CHALLENGE',
  DISCUSSION = 'DISCUSSION',
}

export interface PollOption {
  text: string;
  votes: number;
}

export interface Engagement {
  engagementId: string;
  clubId: string;
  clubName: string;
  type: EngagementType;
  title: string;
  description: string;
  options?: PollOption[]; // For POLL
  venueId?: string;
  date?: Timestamp;
  time?: string;
  deadline?: Timestamp;
  createdBy: string;
  createdAt: Timestamp;
  status: 'ACTIVE' | 'EXPIRED' | 'CLOSED';
  /** For CHALLENGE: measurable goal, checked automatically every night by the Worker. */
  challengeGoal?: ChallengeGoal;
}

export interface ChallengeGoal {
  metric: 'EVENTS_ATTENDED';
  target: number;
  eventType?: EventType | '';
  sameClubOnly?: boolean;
}

export interface Membership {
  membershipId: string;
  studentId: string;
  clubId: string;
  role: ClubRole;
  joinedAt: Timestamp;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface EngagementResponse {
  responseId: string;
  engagementId: string;
  clubId: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  submittedAt: Timestamp;
  responseValue: string; // Text answer, or selected poll option text
}

