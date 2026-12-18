import {
  City,
  Gender,
  MatchUserStatus,
  ReportReason,
  SafetyCheckinStatus,
  SubscriptionPlanId,
  SubscriptionStatus,
  VerificationStatus,
} from './enums';

/** Shape returned to a client viewing another user's profile (never includes phone). */
export interface ProfileSummaryDto {
  userId: string;
  displayName: string;
  age: number;
  city: City;
  bio: string | null;
  photos: string[];
  verificationStatus: VerificationStatus;
  aboutAnswers: { key: string; label: string; value: string }[];
  /** Only set by GET /profiles/:userId (never on your own profile): the viewer's
   * relationship to this person, so the UI can show Pass/Interested before a match
   * is decided and Report/Block once it is. Null if there's no Match between them
   * at all (e.g. a stale or direct link, not someone matching introduced). */
  relationship: ProfileRelationshipDto | null;
}

export interface ProfileRelationshipDto {
  matchId: string;
  myStatus: MatchUserStatus;
  isMutual: boolean;
}

export interface MatchCandidateDto {
  matchId: string;
  profile: ProfileSummaryDto;
  score: number;
  myStatus: MatchUserStatus;
  theirStatus: MatchUserStatus;
  isMutual: boolean;
  introducedAt: string;
  /** A short note sent alongside Interested (Premium only), from me to them. */
  myNote: string | null;
  /** The note they sent alongside their Interested, if any. */
  theirNote: string | null;
  /** Last time the other person was seen active, for an Online/last-seen indicator. */
  theirLastActiveAt: string | null;
}

/** One row in the Chats list: a mutual match plus its most recent message and unread count. */
export interface ConversationSummaryDto {
  matchId: string;
  profile: ProfileSummaryDto;
  theirLastActiveAt: string | null;
  lastMessage: {
    senderId: string;
    content: string | null;
    imageUrl: string | null;
    createdAt: string;
  } | null;
  /** Messages from them I haven't opened the thread to see yet. */
  unreadCount: number;
}

export interface MessageReplyPreviewDto {
  id: string;
  senderId: string;
  content: string | null;
  imageUrl: string | null;
}

export interface MessageDto {
  id: string;
  matchId: string;
  senderId: string;
  content: string | null;
  imageUrl: string | null;
  createdAt: string;
  readAt: string | null;
  /** The message this one is a swipe-to-reply response to, if any. */
  replyTo: MessageReplyPreviewDto | null;
}

export interface SafetyCheckinDto {
  id: string;
  matchId: string | null;
  safetyContactName: string;
  safetyContactPhone: string;
  meetingTime: string;
  checkinTime: string;
  status: SafetyCheckinStatus;
}

export interface CreateReportDto {
  reportedUserId: string;
  matchId?: string;
  reason: ReportReason;
  details?: string;
}

export interface SubscriptionStateDto {
  plan: SubscriptionPlanId;
  status: SubscriptionStatus;
  expiresAt: string | null;
  dailyIntroductionsRemaining: number;
}


export interface MeDto {
  userId: string;
  phone: string;
  role: 'USER' | 'ADMIN';
  onboardingComplete: boolean;
}

/** Returned by POST /auth/session, the handshake right after a Supabase phone sign-in. */
export interface SessionStartedDto extends MeDto {
  isNewUser: boolean;
}

/** Whether a user has enough of a profile (photo + hobbies) to act on matches. */
export interface ProfileReadinessDto {
  hasPhoto: boolean;
  hasHobbies: boolean;
  ready: boolean;
}

export { Gender };
