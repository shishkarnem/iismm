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
  };
  expiresAt: number;
  updatedAt: string;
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
  callbackSecret?: string;
  confirmationCode?: string;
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
  { key: 'docs', label: 'Документы' }
];
