export type SocialPlatformId = 'telegram' | 'vk' | 'okru' | 'dzen' | 'telegraph' | 'livejournal' | 'bastyon' | 'boosty' | 'max' | 'pinterest' | 'discord';

export interface SocialPlatformMeta {
  id: SocialPlatformId;
  label: string;
  shortLabel: string;
  description: string;
  isLive: boolean;
  supportsPersonalWall: boolean;
  supportsGroups: boolean;
  supportsPhotos: boolean;
  supportsVideo: boolean;
  supportsStories: boolean;
  supportsReverseTrigger: boolean;
  supportsLimitsDashboard: boolean;
}

export const SOCIAL_PLATFORM_REGISTRY: SocialPlatformMeta[] = [
  {
    id: 'telegram',
    label: 'Telegram',
    shortLabel: 'TG',
    description: 'Каналы, V2 / Rich посты, альбомы, видео и кружки',
    isLive: true,
    supportsPersonalWall: false,
    supportsGroups: true,
    supportsPhotos: true,
    supportsVideo: true,
    supportsStories: false,
    supportsReverseTrigger: true,
    supportsLimitsDashboard: false
  },
  {
    id: 'vk',
    label: 'ВКонтакте',
    shortLabel: 'ВК',
    description: 'Личная стена, сообщества, альбомы, видео/клипы, истории и лимиты',
    isLive: true,
    supportsPersonalWall: true,
    supportsGroups: true,
    supportsPhotos: true,
    supportsVideo: true,
    supportsStories: true,
    supportsReverseTrigger: true,
    supportsLimitsDashboard: true
  },
  {
    id: 'okru',
    label: 'Одноклассники',
    shortLabel: 'ОК',
    description: 'Личная стена, несколько групп, альбомы фото, видео, обратные триггеры и лимиты',
    isLive: true,
    supportsPersonalWall: true,
    supportsGroups: true,
    supportsPhotos: true,
    supportsVideo: true,
    supportsStories: false,
    supportsReverseTrigger: true,
    supportsLimitsDashboard: true
  },
  {
    id: 'dzen',
    label: 'Дзен',
    shortLabel: 'ДЗЕН',
    description: 'Личные RSS 2.0-ленты, HTML-страницы для Студии Дзена и связка с @zen_sync_bot',
    isLive: true,
    supportsPersonalWall: true,
    supportsGroups: true,
    supportsPhotos: true,
    supportsVideo: true,
    supportsStories: false,
    supportsReverseTrigger: false,
    supportsLimitsDashboard: false
  },
  {
    id: 'telegraph',
    label: 'Telegraph',
    shortLabel: 'TPH',
    description: 'Лонгриды на telegra.ph: создание аккаунта в 1 клик, автопубликация из редактора и сценариев',
    isLive: true,
    supportsPersonalWall: true,
    supportsGroups: false,
    supportsPhotos: true,
    supportsVideo: true,
    supportsStories: false,
    supportsReverseTrigger: false,
    supportsLimitsDashboard: false
  },
  {
    id: 'livejournal',
    label: 'LiveJournal (ЖЖ)',
    shortLabel: 'ЖЖ',
    description: 'Личные журналы и сообщества ЖЖ: публикация через XML-RPC, <lj-cut>, теги и приватность',
    isLive: true,
    supportsPersonalWall: true,
    supportsGroups: true,
    supportsPhotos: true,
    supportsVideo: true,
    supportsStories: false,
    supportsReverseTrigger: false,
    supportsLimitsDashboard: false
  },
  {
    id: 'bastyon',
    label: 'Bastyon',
    shortLabel: 'BST',
    description: 'Pocketnet/Bastyon: быстрый режим без ключей (конвертер правил, теги ≤5, заголовок ≤140) и автопостинг через Webhook',
    isLive: true,
    supportsPersonalWall: true,
    supportsGroups: false,
    supportsPhotos: true,
    supportsVideo: true,
    supportsStories: false,
    supportsReverseTrigger: false,
    supportsLimitsDashboard: false
  },
  {
    id: 'boosty',
    label: 'Boosty',
    shortLabel: 'BSTY',
    description: 'Кросспостинг из Telegram и других соцсетей: автотизер, уровни доступа, теги ≤10, фото ≤20 и Webhook-мост',
    isLive: true,
    supportsPersonalWall: true,
    supportsGroups: false,
    supportsPhotos: true,
    supportsVideo: true,
    supportsStories: false,
    supportsReverseTrigger: false,
    supportsLimitsDashboard: false
  },
  {
    id: 'max',
    label: 'MAX',
    shortLabel: 'MAX',
    description: 'Подключение каналов через кросспостинг (скоро наравне с ВК и ОК)',
    isLive: false,
    supportsPersonalWall: false,
    supportsGroups: true,
    supportsPhotos: true,
    supportsVideo: false,
    supportsStories: false,
    supportsReverseTrigger: false,
    supportsLimitsDashboard: false
  },
  {
    id: 'pinterest',
    label: 'Pinterest',
    shortLabel: 'PIN',
    description: 'Публикация пинов на доски (через раздел кросспостинга)',
    isLive: false,
    supportsPersonalWall: false,
    supportsGroups: true,
    supportsPhotos: true,
    supportsVideo: false,
    supportsStories: false,
    supportsReverseTrigger: false,
    supportsLimitsDashboard: false
  },
  {
    id: 'discord',
    label: 'Discord',
    shortLabel: 'DC',
    description: 'Отправка анонсов в каналы серверов (через раздел кросспостинга)',
    isLive: false,
    supportsPersonalWall: false,
    supportsGroups: true,
    supportsPhotos: true,
    supportsVideo: false,
    supportsStories: false,
    supportsReverseTrigger: false,
    supportsLimitsDashboard: false
  }
];

export const ACTIVE_HUB_PLATFORMS = SOCIAL_PLATFORM_REGISTRY.filter((p) => p.isLive);
