export interface VkAccountPublic {
  vkUserId: string;
  fullName: string;
  firstName: string;
  lastName: string;
  avatarUrl: string;
  email: string;
  scopes: string[];
  hasExtendedScopes: {
    groups: boolean;
    wall: boolean;
    photos: boolean;
    video: boolean;
    docs: boolean;
    stories: boolean;
    stats: boolean;
    market: boolean;
    friends: boolean;
    status: boolean;
    pages: boolean;
    notifications: boolean;
    notes: boolean;
    phone: boolean;
  };
  expiresAt: number;
  updatedAt: string;
}

export interface VkTeamAccountPublic {
  ownerUserId: string;
  ownerName: string;
  vkUserId: string;
  fullName: string;
  avatarUrl: string;
  isOwn: boolean;
  teamName: string;
}

export interface VkTeamInfo {
  teamId: string | null;
  teamName: string;
  isTeamOwner: boolean;
  memberCount: number;
}

export type VkStoryResizeMode = 'fit_blur' | 'fill_crop' | 'fit_bars';

export interface VkStoryConfig {
  enabled: boolean;
  resizeMode: VkStoryResizeMode;
  durationSec: number;
  linkText?: string;
}

export interface VkTargetItem {
  id: string;
  targetType: 'user' | 'group';
  ownerId: string;
  groupId: string | null;
  name: string;
  screenName: string;
  avatarUrl: string;
  role: string;
  isSelected: boolean;
  crosspostTgToVk: boolean;
  crosspostVkToTg: boolean;
  tgChannelId: string;
  storyConfig?: VkStoryConfig;
  callbackSecret?: string;
  confirmationCode?: string;
  ownerUserId?: string;
  ownerName?: string;
  isOwn?: boolean;
  teamName?: string;
}

export interface VkPublishResultRow {
  targetId: string;
  name: string;
  ownerId: string;
  targetType: 'user' | 'group';
  ok: boolean;
  vkPostId?: string;
  postUrl?: string;
  attachmentsUploaded?: number;
  error?: string;
}

export const VK_SCOPE_LABELS: Array<{
  key: keyof VkAccountPublic['hasExtendedScopes'];
  label: string;
}> = [
  { key: 'groups', label: 'Сообщества' },
  { key: 'wall', label: 'Стена' },
  { key: 'photos', label: 'Фото' },
  { key: 'video', label: 'Видео' },
  { key: 'docs', label: 'Документы' },
  { key: 'stories', label: 'Истории' },
  { key: 'stats', label: 'Статистика' },
  { key: 'market', label: 'Товары' },
  { key: 'friends', label: 'Друзья' },
  { key: 'status', label: 'Статус' },
  { key: 'pages', label: 'Wiki-страницы' },
  { key: 'notifications', label: 'Оповещения' },
  { key: 'notes', label: 'Заметки' },
  { key: 'phone', label: 'Телефон' }
];
