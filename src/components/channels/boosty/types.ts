export type BoostyPublishMode = 'converter' | 'webhook';
export type BoostyAccessLevel = 'public' | 'subscribers' | 'paid';

export interface BoostyPublicAccount {
  id: string;
  slug: string;
  displayName: string;
  description: string;
  avatarUrl: string;
  coverUrl: string;
  profileUrl: string;
  newPostUrl: string;
  followersCount: number;
  subscribersCount: number;
  postCount: number;
  publishMode: BoostyPublishMode;
  webhookUrl: string;
  hasWebhookSecret: boolean;
  defaultTags: string;
  defaultAccessLevel: BoostyAccessLevel;
  defaultPriceRub: number;
  defaultIncludeSource: boolean;
  defaultDisableComments: boolean;
  isSelected: boolean;
  status: 'active' | 'error';
  lastCheckMessage: string;
  lastCheckedAt: string;
  ownerUserId: string;
  ownerName: string;
  isOwn: boolean;
  teamName: string;
  postsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BoostyPostItem {
  id: string;
  accountId: string;
  slug: string;
  remotePostId: string;
  url: string;
  title: string;
  bodyText: string;
  teaserText: string;
  coverUrl: string;
  images: string[];
  tags: string;
  accessLevel: BoostyAccessLevel;
  priceRub: number;
  sourceType: 'editor' | 'scenario' | 'test';
  publishMode: BoostyPublishMode;
  status: 'published' | 'prepared';
  publishedAt: string;
}

export interface BoostyRemotePostItem {
  id: string;
  title: string;
  text: string;
  teaserText: string;
  images: string[];
  tags: string[];
  hasAccess: boolean;
  isPublished: boolean;
  createdAt: number;
  url: string;
}

export interface BoostyConvertResult {
  title: string;
  bodyText: string;
  teaserText: string;
  plainText: string;
  images: string[];
  videoUrl: string;
  tags: string[];
  accessLevel: BoostyAccessLevel;
  priceRub: number;
  disableComments: boolean;
  sizeChars: number;
  warnings: string[];
  copyBundle: string;
}

export const BOOSTY_MODE_LABELS: Record<BoostyPublishMode, string> = {
  converter: 'Конвертер + вставка в 1 клик',
  webhook: 'Автопостинг через Webhook-мост'
};

export const BOOSTY_ACCESS_LABELS: Record<BoostyAccessLevel, string> = {
  public: 'Открыт всем',
  subscribers: 'Для подписчиков',
  paid: 'Разовая покупка'
};
