export type DzenChannelMode = 'rss' | 'zen_sync_bot';

export interface DzenPublicChannel {
  id: string;
  name: string;
  slug: string;
  description: string;
  authorName: string;
  category: string;
  adult: boolean;
  mode: DzenChannelMode;
  tgChannelHandle: string;
  dzenChannelUrl: string;
  coverUrl: string;
  isSelected: boolean;
  ownerUserId: string;
  ownerName: string;
  isOwn: boolean;
  teamName: string;
  postsCount: number;
  feedUrl: string;
  pageUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface DzenReadinessCheck {
  ok: boolean;
  feedUrl?: string;
  pageUrl?: string;
  totalItems: number;
  last30DaysItems: number;
  withCoverCount: number;
  meetsInitialDzenRules: boolean;
  warnings: string[];
  sampleTitles: string[];
}

export interface DzenVerificationStatus {
  ok: boolean;
  isAdmin: boolean;
  configured: boolean;
  metaTagName: 'zen-verification' | 'yandex-verification';
  metaToken: string;
  verificationFilename: string;
  verificationFileUrl: string;
  verificationContent: string;
  updatedAt: string;
}
