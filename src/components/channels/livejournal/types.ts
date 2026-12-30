export type LjSecurityMode = 'public' | 'friends' | 'private';

export interface LjPublicAccount {
  id: string;
  username: string;
  fullname: string;
  journalUrl: string;
  usejournals: string[];
  defaultJournal: string;
  defaultSecurity: LjSecurityMode;
  defaultTags: string;
  defaultNoComments: boolean;
  avatarUrl: string;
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

export interface LjPostItem {
  id: string;
  accountId: string;
  journal: string;
  itemid: number;
  url: string;
  subject: string;
  plainText: string;
  coverUrl: string;
  security: LjSecurityMode;
  tags: string;
  sourceType: 'editor' | 'scenario' | 'test';
  publishedAt: string;
}

export const LJ_SECURITY_LABELS: Record<LjSecurityMode, string> = {
  public: 'Открыто всем',
  friends: 'Только друзьям',
  private: 'Личная запись'
};
