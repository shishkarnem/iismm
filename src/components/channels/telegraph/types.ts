export interface TelegraphPublicAccount {
  id: string;
  shortName: string;
  authorName: string;
  authorUrl: string;
  tokenHint: string;
  pageCount: number;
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

export interface TelegraphPostItem {
  id: string;
  accountId: string;
  path: string;
  url: string;
  title: string;
  plainText: string;
  coverUrl: string;
  views: number;
  sourceType: 'editor' | 'scenario' | 'test';
  publishedAt: string;
}
