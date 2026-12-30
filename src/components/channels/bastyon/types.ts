export type BastyonPublishMode = 'converter' | 'webhook';

export interface BastyonPublicAccount {
  id: string;
  handle: string;
  address: string;
  displayName: string;
  about: string;
  avatarUrl: string;
  profileUrl: string;
  subscribersCount: number;
  reputation: number;
  postCount: number;
  publishMode: BastyonPublishMode;
  rpcUrl: string;
  webhookUrl: string;
  hasWebhookSecret: boolean;
  defaultTags: string;
  defaultLang: 'ru' | 'en';
  defaultIncludeSource: boolean;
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

export interface BastyonPostItem {
  id: string;
  accountId: string;
  handle: string;
  txid: string;
  url: string;
  caption: string;
  messageMarkdown: string;
  coverUrl: string;
  images: string[];
  tags: string;
  lang: 'ru' | 'en';
  sourceType: 'editor' | 'scenario' | 'test';
  publishMode: BastyonPublishMode;
  status: 'published' | 'prepared';
  publishedAt: string;
}

export interface BastyonConvertResult {
  caption: string;
  message: string;
  plainText: string;
  images: string[];
  videoUrl: string;
  tags: string[];
  lang: 'ru' | 'en';
  sizeBytes: number;
  warnings: string[];
  copyBundle: string;
}

export const BASTYON_MODE_LABELS: Record<BastyonPublishMode, string> = {
  converter: 'Конвертер + публикация в 1 клик',
  webhook: 'Автопостинг через Webhook / Ноду'
};
