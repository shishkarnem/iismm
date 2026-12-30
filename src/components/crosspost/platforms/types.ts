export type CrosspostPlatform = 'discord' | 'okru' | 'pinterest' | 'max' | 'aggregator';

export type CrosspostChannelStatus = 'active' | 'pending' | 'error' | 'future';

export interface CrosspostChannelConfig {
  // Discord
  discordMode?: 'webhook' | 'bot';
  discordChannelId?: string;
  discordUsername?: string;
  discordAvatarUrl?: string;
  // Odnoklassniki (OK.ru)
  okGroupId?: string;
  okAppKey?: string;
  // Pinterest
  pinterestBoardId?: string;
  pinterestUseSandbox?: boolean;
  // MAX (future-ready pending NPD/IP/OOO)
  maxChatId?: string;
  // Generic API Aggregator bridge
  aggregatorMethod?: 'POST' | 'PUT';
  aggregatorAuthType?: 'bearer' | 'x_api_key' | 'custom_header' | 'none';
  aggregatorAuthHeader?: string;
  aggregatorTargetPlatforms?: string[];
  aggregatorPingMode?: 'post_ping' | 'head_check';
}

export interface SafeCrosspostChannelView {
  id: string;
  userId: string;
  platform: CrosspostPlatform;
  name: string;
  endpointHint: string;
  hasSecret: boolean;
  secretHint: string;
  config: CrosspostChannelConfig;
  status: CrosspostChannelStatus;
  lastCheckMessage: string;
  lastCheckedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrosspostJobRecord {
  id: string;
  userId: string;
  postId: string;
  channelId: string;
  channelName: string;
  platform: CrosspostPlatform;
  status: 'pending' | 'published' | 'failed';
  title: string;
  formattedText: string;
  mediaUrlsJson: string;
  externalPostId: string;
  externalPostUrl: string;
  errorText: string;
  attempts: number;
  createdAt: string;
  updatedAt: string;
  publishedAt: string;
}

export interface SavedPostOption {
  id: string;
  title: string;
  text: string;
  mediaUrls: string[];
  createdAt: string;
}

export interface PublishOutcome {
  ok: boolean;
  channelId: string;
  channelName: string;
  platform: CrosspostPlatform;
  job: CrosspostJobRecord;
}

export interface PlatformCatalogItem {
  id: CrosspostPlatform;
  title: string;
  shortLabel: string;
  badge: string;
  summary: string;
  requirements: string;
  charLimit: number;
  supportsMedia: boolean;
  requiresImage?: boolean;
  isFuture?: boolean;
}

export const PLATFORM_CATALOG: PlatformCatalogItem[] = [
  {
    id: 'discord',
    title: 'Discord',
    shortLabel: 'Discord',
    badge: 'Готово · Бесплатно',
    summary: 'Публикация через Webhook (простейший старт за 1 минуту) или через Bot API. Автоматическая разбивка длинных текстов и прикрепление картинок.',
    requirements: 'Webhook URL канала Discord или Bot Token + Channel ID.',
    charLimit: 2000,
    supportsMedia: true
  },
  {
    id: 'okru',
    title: 'Одноклассники (OK.ru)',
    shortLabel: 'OK.ru',
    badge: 'Готово · Работает в РФ',
    summary: 'Официальный REST API Одноклассников (mediatopic.post). Публикация текста, ссылок и до 5 изображений в группу или личную ленту без самозанятости.',
    requirements: 'Вечный Access Token + Application Key + Secret Key (из apiok.ru) + ID группы.',
    charLimit: 6000,
    supportsMedia: true
  },
  {
    id: 'pinterest',
    title: 'Pinterest',
    shortLabel: 'Pinterest',
    badge: 'Готово · Бесплатный API v5',
    summary: 'Официальный API v5 (POST /v5/pins). Автоматически находит ваши доски при проверке и публикует пины с заголовком, описанием, ссылкой и картинкой.',
    requirements: 'Access Token Pinterest (права pins:write, boards:read) + ID доски и ссылка на картинку.',
    charLimit: 800,
    supportsMedia: true,
    requiresImage: true
  },
  {
    id: 'aggregator',
    title: 'API-агрегатор (шлюз)',
    shortLabel: 'API-агрегатор',
    badge: 'Готово · Универсальный мост',
    summary: 'Универсальный REST/Webhook-адаптер для бесплатного или собственного шлюза, который принимает готовый пост и рассылает его в нужные соцсети.',
    requirements: 'HTTP(S)-адрес вашего шлюза, метод POST/PUT и при необходимости заголовок авторизации.',
    charLimit: 8000,
    supportsMedia: true
  },
  {
    id: 'max',
    title: 'MAX (мессенджер)',
    shortLabel: 'MAX',
    badge: 'На будущее · Нужна НПД/ИП/ООО',
    summary: 'Адаптер уже подготовлен под platform-api2.max.ru. Можно сохранить черновик канала заранее и активировать после получения статуса НПД, ИП или ООО.',
    requirements: 'Токен бота из dev.max.ru и chat_id канала или чата.',
    charLimit: 4000,
    supportsMedia: true,
    isFuture: true
  }
];

export interface RoadmapWaveItem {
  wave: string;
  title: string;
  platforms: string;
  access: string;
  note: string;
}

export const ROADMAP_WAVES: RoadmapWaveItem[] = [
  {
    wave: 'Подключено · Бесплатно',
    title: 'Единый каркас и готовые площадки',
    platforms: 'Discord, Одноклассники (OK.ru), Pinterest, универсальный API-агрегатор, заготовка под MAX',
    access: '0 ₽ · Без платных API',
    note: 'Единое хранилище подключений с шифрованием токенов, журнал публикаций и повтор отправки.'
  },
  {
    wave: 'Следующий шаг · По желанию',
    title: 'TikTok (черновики) и Reddit',
    platforms: 'TikTok Content Posting API (черновики), Reddit',
    access: 'Бесплатно после простой регистрации приложения',
    note: 'Для TikTok на старте без аудита доступны личные видео/черновики; Reddit требует одобрения бесплатной заявки.'
  },
  {
    wave: 'С модерацией Meta',
    title: 'Instagram Business, Threads, Facebook Pages',
    platforms: 'Threads, Instagram Business, Facebook Pages',
    access: 'Бесплатные квоты после проверки приложения',
    note: 'Нужны бизнес-аккаунт и проверка приложения; запросы с нашего сервера идут из Европы.'
  },
  {
    wave: 'Ограничено или исключено',
    title: 'Сложные площадки',
    platforms: 'X (Twitter), TenChat, Pikabu, VC.ru (LinkedIn убран)',
    access: 'Без платных API и без экспериментального JWT',
    note: 'LinkedIn убран из-за ограничений регистрации из РФ. Для X, TenChat, Pikabu и VC.ru удобнее RSS, ручное копирование или свой шлюз.'
  }
];

export function getPlatformMeta(platform: CrosspostPlatform): PlatformCatalogItem {
  return PLATFORM_CATALOG.find((p) => p.id === platform) || PLATFORM_CATALOG[0];
}

export function getStatusBadgeMeta(status: CrosspostChannelStatus): { label: string; className: string } {
  switch (status) {
    case 'active':
      return {
        label: 'Подключён',
        className: 'bg-sky-100/90 text-sky-900 border-sky-300'
      };
    case 'future':
      return {
        label: 'На будущее',
        className: 'bg-orange-100/90 text-orange-900 border-orange-300'
      };
    case 'error':
      return {
        label: 'Ошибка',
        className: 'bg-rose-100/90 text-rose-900 border-rose-300'
      };
    default:
      return {
        label: 'Ожидает проверки',
        className: 'bg-pink-100/90 text-pink-900 border-pink-300'
      };
  }
}

export function getJobStatusMeta(status: CrosspostJobRecord['status']): { label: string; className: string } {
  if (status === 'published') {
    return {
      label: 'Опубликовано',
      className: 'bg-sky-100/90 text-sky-900 border-sky-300'
    };
  }
  if (status === 'failed') {
    return {
      label: 'Ошибка',
      className: 'bg-rose-100/90 text-rose-900 border-rose-300'
    };
  }
  return {
    label: 'В обработке',
    className: 'bg-orange-100/90 text-orange-900 border-orange-300'
  };
}
