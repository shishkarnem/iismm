export interface OkAccountPublic {
  id: string;
  ownerUserId: string;
  ownerName?: string;
  isOwn: boolean;
  okUserId: string;
  fullName: string;
  avatarUrl?: string;
  expiresAt?: number;
  updatedAt?: string;
}

export interface OkTargetPublic {
  id: string;
  ownerUserId: string;
  ownerName?: string;
  isOwn: boolean;
  okUserId: string;
  targetType: 'user' | 'group';
  groupId: string;
  name: string;
  shortName?: string;
  avatarUrl?: string;
  role?: string;
  isSelected: boolean;
  crosspostTgToOk: boolean;
  crosspostOkToTg: boolean;
  tgChannelId?: string;
  sourceChannelId?: string;
}

export interface OkLimitsPolicy {
  groupPostsPerDay: number;
  groupPostsPerHour: number;
  groupMinPostIntervalMin: number;
  userPostsPerDay: number;
  userPostsPerHour: number;
  userMinPostIntervalMin: number;
  videosPerDay: number;
  videosPerHour: number;
  photosPerDay: number;
  photosPerHour: number;
  multiTargetStaggerMin: number;
  multiTargetJitterSec: number;
}

export interface OkTargetLimitStatus {
  targetId: string;
  targetName: string;
  targetType: 'user' | 'group';
  groupId: string;
  isOwn: boolean;
  ownerName?: string;
  limits: {
    postsPerDay: number;
    postsPerHour: number;
    photosPerDay: number;
    photosPerHour: number;
    videosPerDay: number;
    videosPerHour: number;
  };
  usage: {
    postsLastHour: number;
    postsLastDay: number;
    photosLastHour: number;
    photosLastDay: number;
    videosLastHour: number;
    videosLastDay: number;
    queuedJobs: number;
  };
  isLimitedNow: boolean;
  limitNote: string;
  nextPostSlotLabel: string;
}

export interface OkDeferredJobView {
  id: string;
  targetId: string;
  targetName: string;
  targetType: 'user' | 'group';
  source: string;
  textPreview: string;
  mediaCount: number;
  reasonText: string;
  scheduledForLabel: string;
  status: string;
  lastError: string;
  postUrl: string;
}
