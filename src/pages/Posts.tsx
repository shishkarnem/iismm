import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, FileText, Plus, Sparkles } from 'lucide-react';
import { Channel, DayRequest, PostTemplate, User } from '../types';
import { canUseRazgon } from '../utils/tariff/tariffUtils';
import { pickRandomMorningTimeMsk } from '../utils/schedule/morningTimeRandomizer';
import { getPostStatusBucket } from '../utils/formatting/postStats';
import {
  consumeTakeStylePayload,
  GenerationTemplateItem,
  TakeStylePayload
} from '../components/templates/useTemplatesCatalog';

const PostTelegramEditor = lazy(() => import('../components/PostTelegramEditor'));
const ScenariosPage = lazy(() =>
  import('../components/ScenariosPage').then((m) => ({ default: m.ScenariosPage }))
);
const FreeCrosspostingView = lazy(() => import('../components/FreeCrosspostingView'));
const VkPostEditorTab = lazy(() =>
  import('../components/post-editor/vk/VkPostEditorTab').then((m) => ({ default: m.VkPostEditorTab }))
);
const OkPostEditorTab = lazy(() =>
  import('../components/post-editor/ok/OkPostEditorTab').then((m) => ({ default: m.OkPostEditorTab }))
);
const DzenPostEditorTab = lazy(() =>
  import('../components/post-editor/dzen/DzenPostEditorTab').then((m) => ({ default: m.DzenPostEditorTab }))
);
const TelegraphPostEditorTab = lazy(() =>
  import('../components/post-editor/telegraph/TelegraphPostEditorTab').then((m) => ({ default: m.TelegraphPostEditorTab }))
);
const LjPostEditorTab = lazy(() =>
  import('../components/post-editor/livejournal/LjPostEditorTab').then((m) => ({ default: m.LjPostEditorTab }))
);
const BastyonPostEditorTab = lazy(() =>
  import('../components/post-editor/bastyon/BastyonPostEditorTab').then((m) => ({ default: m.BastyonPostEditorTab }))
);
const BoostyPostEditorTab = lazy(() =>
  import('../components/post-editor/boosty/BoostyPostEditorTab').then((m) => ({ default: m.BoostyPostEditorTab }))
);

import { NeurosphereLoader } from '../components/loaders/NeurosphereLoader';

const PostsSubViewFallback = () => <NeurosphereLoader variant="viewport" />;
import { TariffGateModal } from '../components/tariffs/TariffGateBanner';
import { AcademyHelpButton } from '../components/academy/AcademyHelpModal';
import { ResponsiveActionBtn } from '../components/ui-kit/ResponsiveActionBtn';
import {
  NeuroplanGeneratorSection,
  NeuroplanTopicItem
} from '../components/posts-list/NeuroplanGeneratorSection';
import { PostsCardsAndTableList } from '../components/posts-list/PostsCardsAndTableList';
import {
  PostsWorkspaceNav,
  PostsWorkspaceTabKey
} from '../components/posts-list/PostsWorkspaceNav';
import { isNeuroplanPath } from '../hooks/useAppRouting';

interface PostsProps {
  dayRequests: DayRequest[];
  channels: Channel[];
  templates?: PostTemplate[];
  currentUser?: User | null;
  onAddDayRequest: (req: Partial<DayRequest>) => Promise<any>;
  onUpdateDayRequest: (id: string, updated: Partial<DayRequest>) => Promise<any>;
  onDeleteDayRequest: (id: string) => Promise<void>;
  onSaveDayRequest: (request: Partial<DayRequest>) => Promise<any>;
  onPublishToTelegram: (
    title: string,
    content: string,
    dayRequestId: string,
    formattingOptions?: any
  ) => Promise<void>;
  onSaveTemplate?: (template: {
    type: 'header' | 'postText' | 'signature' | 'full';
    name: string;
    category?: string;
    content: string;
  }) => Promise<void>;
  selectedPostId?: string | null;
  onSelectPostId?: (id: string | null) => void;
  telegramId?: number;
  currentPath?: string;
  onNavigate?: (path: string) => void;
  onRefresh?: () => Promise<void> | void;
}

export default function Posts({
  dayRequests,
  channels,
  templates = [],
  currentUser,
  onAddDayRequest,
  onDeleteDayRequest,
  onSaveDayRequest,
  onPublishToTelegram,
  onSaveTemplate,
  selectedPostId: externalSelectedPostId,
  onSelectPostId: externalOnSelectPostId,
  telegramId,
  currentPath,
  onNavigate,
  onRefresh
}: PostsProps) {
  const [internalSelectedPostId, setInternalSelectedPostId] = useState<string | null>(null);
  const [postToDelete, setPostToDelete] = useState<DayRequest | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [postToCopy, setPostToCopy] = useState<DayRequest | null>(null);
  const [isCopying, setIsCopying] = useState(false);

  const activePostId =
    externalSelectedPostId !== undefined ? externalSelectedPostId : internalSelectedPostId;

  const userProfilePostsId = currentUser?.id || currentUser?.telegramId || '16926299042';
  const userFeedUrl = `/posts${userProfilePostsId}`;
  const userRedactorUrl = `/posts${userProfilePostsId}/redactor`;

  const getSubTabFromPath = (
    path?: string
  ): 'posts' | 'neuroplan' | 'scenarios' | 'crosspost' => {
    if (!path) return 'posts';
    if (isNeuroplanPath(path)) return 'neuroplan';
    if (path.startsWith('/scenarios')) return 'scenarios';
    if (path.startsWith('/crosspost')) return 'crosspost';
    return 'posts';
  };

  const [localSubTab, setLocalSubTab] = useState<
    'posts' | 'neuroplan' | 'scenarios' | 'crosspost'
  >('posts');
  const currentSubTab = currentPath ? getSubTabFromPath(currentPath) : localSubTab;

  const [viewMode, setViewMode] = useState<'cards' | 'list'>('cards');
  const [editorPlatform, setEditorPlatform] = useState<'telegram' | 'vk' | 'okru' | 'dzen' | 'telegraph' | 'livejournal' | 'bastyon' | 'boosty'>('telegram');

  const isVkPostRecord = (post?: DayRequest | null): boolean => {
    if (!post) return false;
    const cat = String(post.category || '').trim().toLowerCase();
    const ch = String(post.channel || '').trim().toLowerCase();
    const tpl = String(post.requestTemplate || '').trim().toLowerCase();
    const metaPlatform = String((post as any)?.styleMeta?.platform || '').trim().toLowerCase();
    return (
      metaPlatform === 'vk' ||
      cat === 'вконтакте' ||
      cat.includes('вконтакте') ||
      ch === 'вконтакте' ||
      tpl.startsWith('сценарий вконтакте:')
    );
  };

  const [isFallbackFetching, setIsFallbackFetching] = useState(false);
  const [fallbackPost, setFallbackPost] = useState<DayRequest | null>(null);
  const [fallbackNotFound, setFallbackNotFound] = useState(false);

  useEffect(() => {
    void import('../components/PostTelegramEditor');
  }, []);

  const [takeStyleDraft, setTakeStyleDraft] = useState<TakeStylePayload | null>(null);

  useEffect(() => {
    if (currentPath && (currentPath.includes('/redactor') || isNeuroplanPath(currentPath))) {
      setInternalSelectedPostId(null);
      if (externalOnSelectPostId) {
        externalOnSelectPostId(null);
      }
      if (currentPath.includes('/redactor')) {
        const pending = consumeTakeStylePayload();
        if (pending) {
          setTakeStyleDraft(pending);
        }
      }
    } else if (takeStyleDraft) {
      setTakeStyleDraft(null);
    }
  }, [currentPath, externalOnSelectPostId]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activePostId]);

  useEffect(() => {
    if (currentSubTab === 'posts' && !activePostId && onRefresh) {
      void onRefresh();
    }
  }, [currentSubTab, activePostId]);

  const setActivePostId = (id: string | null) => {
    if (externalOnSelectPostId) {
      externalOnSelectPostId(id);
    } else {
      setInternalSelectedPostId(id);
    }
    if (onNavigate) {
      onNavigate(id ? `/posts/${id}` : userRedactorUrl);
    } else {
      window.history.pushState(null, '', id ? `/posts/${id}` : userRedactorUrl);
    }
  };
  const [neuroplanIdea, setNeuroplanIdea] = useState<string>('');
  const [neuroplanTemplate, setNeuroplanTemplate] = useState<GenerationTemplateItem | null>(null);
  const [neuroplanStyle, setNeuroplanStyle] = useState<GenerationTemplateItem | null>(null);
  const [isGeneratingNeuroplan, setIsGeneratingNeuroplan] = useState<boolean>(false);
  const [generatedTopics, setGeneratedTopics] = useState<NeuroplanTopicItem[]>([]);
  const [isApprovingNeuroplan, setIsApprovingNeuroplan] = useState<boolean>(false);
  const [neuroplanStatus, setNeuroplanStatus] = useState<string | null>(null);
  const [isNeuroplanGateOpen, setIsNeuroplanGateOpen] = useState<boolean>(false);

  const [isCreatingPost, setIsCreatingPost] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTopic, setSelectedTopic] = useState('');
  const [formatFilter, setFormatFilter] = useState<'all' | 'v2' | 'rich'>('all');
  const [scheduleFilter, setScheduleFilter] = useState<'all' | 'auto' | 'manual'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'scheduled' | 'error' | 'published'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title' | 'category'>('newest');

  const hasRazgonAccess = canUseRazgon(currentUser?.tariff, (currentUser as any)?.role);

  const uniqueTopics = useMemo(
    () => Array.from(new Set(dayRequests.map((r) => r.category).filter(Boolean))) as string[],
    [dayRequests]
  );

  const baseFilteredPosts = useMemo(() => {
    return dayRequests.filter((post) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !searchQuery ||
        (post.title && post.title.toLowerCase().includes(q)) ||
        (post.postText && post.postText.toLowerCase().includes(q)) ||
        (post.requestTemplate && post.requestTemplate.toLowerCase().includes(q));

      const matchesTopic = !selectedTopic || post.category === selectedTopic;

      const textContent = post.postText || post.requestTemplate || '';
      const isRich =
        post.messageFormat === 'rich' ||
        (/(?:^|\n)\s*#{1,6}\s+[^\s#]|<details|<tg-collage|<tg-slideshow|\|:?---|`{3}|-\s*\[[ xX]\]|<table>|<spoiler>|<\/tg-(?:collage|slideshow|button|document)/i.test(
          textContent
        ) &&
          post.messageFormat !== 'v2');

      const matchesFormat =
        formatFilter === 'all' ||
        (formatFilter === 'rich' && isRich) ||
        (formatFilter === 'v2' && !isRich);

      const matchesSchedule =
        scheduleFilter === 'all' ||
        (scheduleFilter === 'auto' && post.triggerSchedule?.enabled) ||
        (scheduleFilter === 'manual' && !post.triggerSchedule?.enabled);

      return matchesSearch && matchesTopic && matchesFormat && matchesSchedule;
    });
  }, [dayRequests, searchQuery, selectedTopic, formatFilter, scheduleFilter]);

  const statusCounts = useMemo(() => {
    let scheduled = 0;
    let error = 0;
    let published = 0;
    for (const post of baseFilteredPosts) {
      const b = getPostStatusBucket(post);
      if (b === 'scheduled') scheduled += 1;
      else if (b === 'error') error += 1;
      else if (b === 'published') published += 1;
    }
    return { scheduled, error, published };
  }, [baseFilteredPosts]);

  const processedPosts = useMemo(() => {
    const result =
      statusFilter === 'all'
        ? [...baseFilteredPosts]
        : baseFilteredPosts.filter((p) => getPostStatusBucket(p) === statusFilter);

    const getCreatedTime = (item: DayRequest) => {
      const ts = item.createdAt ? new Date(item.createdAt).getTime() : NaN;
      if (!Number.isNaN(ts)) return ts;
      const numericId = Number(item.id);
      if (Number.isFinite(numericId) && numericId > 1e11) return numericId;
      return 0;
    };

    return result.sort((a, b) => {
      if (sortBy === 'newest') {
        const diff = getCreatedTime(b) - getCreatedTime(a);
        return diff !== 0 ? diff : (b.id || '').localeCompare(a.id || '');
      }
      if (sortBy === 'oldest') {
        const diff = getCreatedTime(a) - getCreatedTime(b);
        return diff !== 0 ? diff : (a.id || '').localeCompare(b.id || '');
      }
      if (sortBy === 'title') return (a.title || '').localeCompare(b.title || '');
      if (sortBy === 'category') return (a.category || '').localeCompare(b.category || '');
      return 0;
    });
  }, [baseFilteredPosts, statusFilter, sortBy]);

  const handleConfirmCopy = async () => {
    if (!postToCopy) return;
    setIsCopying(true);
    try {
      const copyData: Partial<DayRequest> = {
        title: postToCopy.title ? `${postToCopy.title} (копия)` : 'Копия поста',
        category: postToCopy.category || 'общий',
        requestTemplate: postToCopy.requestTemplate || '',
        postText: postToCopy.postText || '',
        imagePrompt: postToCopy.imagePrompt || '',
        signature: postToCopy.signature || '',
        messageFormat: postToCopy.messageFormat || 'v2',
        uppercaseHeader: false,
        linkPreviewEnabled: postToCopy.linkPreviewEnabled !== false,
        includeTitleInPost: postToCopy.includeTitleInPost === true,
        attachmentType: postToCopy.attachmentType || 'none',
        attachmentUrl: postToCopy.attachmentUrl || '',
        attachmentUrls: postToCopy.attachmentUrls ? [...postToCopy.attachmentUrls] : [],
        audioFormat: postToCopy.audioFormat,
        channel: postToCopy.channel || '',
        channels: postToCopy.channels ? [...postToCopy.channels] : [],
        inlineButtons: postToCopy.inlineButtons
          ? JSON.parse(JSON.stringify(postToCopy.inlineButtons))
          : [],
        uniquenessMemoryCount: postToCopy.uniquenessMemoryCount || 0,
        triggerSchedule: postToCopy.triggerSchedule
          ? JSON.parse(JSON.stringify(postToCopy.triggerSchedule))
          : { enabled: false }
      };
      const created = await onAddDayRequest(copyData);
      setPostToCopy(null);
      if (created && created.id) {
        setActivePostId(created.id);
      }
    } catch (err) {
      console.error('Failed to copy post:', err);
    } finally {
      setIsCopying(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!postToDelete) return;
    setIsDeleting(true);
    try {
      await onDeleteDayRequest(postToDelete.id);
      if (activePostId === postToDelete.id) {
        setActivePostId(null);
      }
      setPostToDelete(null);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCreateNewPost = async () => {
    if (isCreatingPost) return;
    setIsCreatingPost(true);
    setCreateError(null);
    try {
      const defaultChannel =
        channels[0]?.username || (channels[0]?.telegramId ? String(channels[0].telegramId) : '');
      const created = await onAddDayRequest({
        title: 'Новый пост без названия',
        category: selectedTopic || 'общее',
        channel: defaultChannel,
        channels: defaultChannel ? [defaultChannel] : [],
        status: 'создается',
        requestTemplate: '',
        postText: '',
        signature: '',
        messageFormat: 'v2',
        uppercaseHeader: false,
        includeTitleInPost: false,
        inlineButtons: [],
        triggerSchedule: {
          enabled: false
        }
      });

      if (created && created.id) {
        setFallbackPost(created);
        setFallbackNotFound(false);
        setActivePostId(created.id);
      } else {
        throw new Error('База данных не вернула идентификатор созданного поста');
      }
    } catch (e: any) {
      setCreateError(e.message || 'Не удалось создать публикацию в базе данных.');
    } finally {
      setIsCreatingPost(false);
    }
  };

  const handleGenerateNeuroplanTopics = async () => {
    if (!hasRazgonAccess) {
      setIsNeuroplanGateOpen(true);
      return;
    }
    if (!neuroplanIdea.trim()) {
      setNeuroplanStatus('Укажите идею или тему для генерации нейроплана');
      return;
    }
    setIsGeneratingNeuroplan(true);
    setNeuroplanStatus(null);
    try {
      const cleanUserId = currentUser?.id || currentUser?.telegramId || '16926299042';
      const recentTitles = (dayRequests || []).map((r) => r.title?.trim()).filter(Boolean);
      const res = await fetch('/api/protalk/neuroplan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topicIdea: neuroplanIdea.trim(),
          userId: cleanUserId,
          telegramId: telegramId || currentUser?.telegramId,
          historyTitles: recentTitles,
          templateId: neuroplanTemplate?.id,
          templatePrompt: neuroplanTemplate?.prompt,
          styleId: neuroplanStyle?.id,
          styleTitle: neuroplanStyle?.title,
          stylePrompt: neuroplanStyle?.prompt
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка создания нейроплана');
      if (data.topics && Array.isArray(data.topics)) {
        setGeneratedTopics(
          data.topics.map((t: any, idx: number) => ({
            id: t.id || `np_top_${Date.now()}_${idx}`,
            title: t.title || (typeof t === 'string' ? t : 'Тема поста'),
            postText: t.postText || '',
            imagePrompt: t.imagePrompt || '',
            scheduledDate: t.scheduledDate || '',
            scheduledTime: t.scheduledTime || pickRandomMorningTimeMsk(),
            selected: true,
            expanded: false
          }))
        );
        setNeuroplanStatus(
          'Нейросеть сгенерировала 15 уникальных тем с готовыми текстами, промптами для обложек и датами публикаций'
        );
      }
    } catch (e: any) {
      setNeuroplanStatus(e.message || 'Ошибка создания нейроплана');
    } finally {
      setIsGeneratingNeuroplan(false);
    }
  };

  const handleApproveNeuroplanDrafts = async () => {
    const selected = generatedTopics
      .filter((t) => t.selected && t.title.trim())
      .map((t) => ({
        title: t.title.trim(),
        postText: t.postText || '',
        imagePrompt: t.imagePrompt || '',
        scheduledDate: t.scheduledDate || '',
        scheduledTime: t.scheduledTime || pickRandomMorningTimeMsk()
      }));

    if (selected.length === 0) {
      setNeuroplanStatus('Выберите хотя бы одну тему для сохранения');
      return;
    }
    setIsApprovingNeuroplan(true);
    setNeuroplanStatus(null);
    try {
      const cleanUserId = currentUser?.id || currentUser?.telegramId || '16926299042';
      const targetChannel =
        channels[0]?.username || (channels[0]?.telegramId ? String(channels[0].telegramId) : '');
      const res = await fetch('/api/protalk/neuroplan/create-drafts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topics: selected,
          userId: cleanUserId,
          channel: targetChannel,
          topicIdea: neuroplanIdea.trim(),
          category: neuroplanIdea.trim(),
          styleId: neuroplanStyle?.id || neuroplanTemplate?.id,
          styleTitle: neuroplanStyle?.title || neuroplanTemplate?.title,
          stylePrompt: neuroplanStyle?.prompt || neuroplanTemplate?.prompt
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Ошибка создания публикаций');
      await onRefresh?.();
      setGeneratedTopics([]);
      setNeuroplanIdea('');
      setNeuroplanStatus(`Создано ${selected.length} публикаций с расписанием в разделе Черновики`);
      if (onNavigate) {
        onNavigate(userRedactorUrl);
      }
    } catch (e: any) {
      setNeuroplanStatus(e.message || 'Ошибка сохранения публикаций');
    } finally {
      setIsApprovingNeuroplan(false);
    }
  };

  const dayRequestsWithFallback = useMemo(() => {
    if (!fallbackPost) return dayRequests;
    if (dayRequests.some((p) => p.id === fallbackPost.id)) return dayRequests;
    return [fallbackPost, ...dayRequests];
  }, [dayRequests, fallbackPost]);

  const activePost = dayRequestsWithFallback.find((p) => p.id === activePostId);

  useEffect(() => {
    if (activePost) {
      setEditorPlatform(isVkPostRecord(activePost) ? 'vk' : 'telegram');
    } else if (!activePostId && takeStyleDraft) {
      setEditorPlatform('telegram');
    }
  }, [activePost?.id, activePostId, Boolean(takeStyleDraft)]);

  useEffect(() => {
    if (!activePostId) {
      setFallbackPost(null);
      setFallbackNotFound(false);
      setIsFallbackFetching(false);
      return;
    }
    if (activePost) {
      setFallbackNotFound(false);
      setIsFallbackFetching(false);
      return;
    }
    let cancelled = false;
    setIsFallbackFetching(true);
    setFallbackNotFound(false);
    const uid = currentUser?.id ? `?userId=${encodeURIComponent(currentUser.id)}` : '';
    fetch(`/api/day-requests/${encodeURIComponent(activePostId)}${uid}`, { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) throw new Error('not_found');
        return await r.json();
      })
      .then((item) => {
        if (cancelled) return;
        if (item && item.id) {
          setFallbackPost(item);
          void onRefresh?.();
        } else {
          setFallbackNotFound(true);
        }
      })
      .catch(() => {
        if (!cancelled) setFallbackNotFound(true);
      })
      .finally(() => {
        if (!cancelled) setIsFallbackFetching(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activePostId, Boolean(activePost), currentUser?.id]);

  if (activePostId && !activePost && !isCreatingPost) {
    return (
      <div className="space-y-4">
        <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400">
          <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/80 via-pink-100/80 via-orange-100/80 via-pink-100/80 to-sky-100/80 backdrop-blur-md p-6 text-center space-y-4">
            {fallbackNotFound && !isFallbackFetching ? (
              <>
                <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
                <p className="text-[14px] font-bold text-slate-800">
                  Публикация не найдена в базе данных или была удалена.
                </p>
              </>
            ) : (
              <NeurosphereLoader
                variant="inline"
                label="Загрузка публикации из базы данных..."
              />
            )}
            <div className="flex justify-center">
              <ResponsiveActionBtn
                icon={<ArrowLeft size={16} />}
                label="Назад к списку постов"
                onClick={() => setActivePostId(null)}
                variant="outline"
                alwaysShowLabel={true}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Режим редактирования выбранного поста или создания нового по кнопке «Взять стиль»
  if ((activePostId && activePost) || (takeStyleDraft && !activePostId)) {
    const activeMediaItems: Array<{ url?: string; posterUrl?: string; type?: string }> =
      Array.isArray((activePost as any)?.styleMeta?.mediaItems)
        ? (activePost as any).styleMeta.mediaItems
        : [];
    const initialVkMedia = Array.from(
      new Set(
        [
          ...(Array.isArray(activePost?.attachmentUrls) ? activePost.attachmentUrls : []),
          ...(Array.isArray((activePost as any)?.albumUrls) ? (activePost as any).albumUrls : []),
          ...activeMediaItems.map((m) => m?.url || m?.posterUrl || ''),
          ...(activePost?.attachmentUrl ? [activePost.attachmentUrl] : [])
        ]
          .map((u) => String(u || '').trim())
          .filter(Boolean)
      )
    );

    return (
      <div className="space-y-4 min-w-0">
        {/* Platform switcher: Telegram (V2/Rich) · VKontakte · Odnoklassniki */}
        <div className="p-[1.5px] rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 shadow-sm min-w-0">
          <div className="rounded-[14.5px] bg-gradient-to-r from-sky-100/88 via-pink-100/88 via-orange-100/88 via-pink-100/88 to-sky-100/88 backdrop-blur-xl p-2 min-w-0">
            {/* Mobile: dropdown select (no horizontal scroll!) */}
            <div className="sm:hidden">
              <select
                value={editorPlatform}
                onChange={(e) => setEditorPlatform(e.target.value as 'telegram' | 'vk' | 'okru' | 'dzen' | 'telegraph' | 'livejournal' | 'bastyon' | 'boosty')}
                aria-label="Площадка публикации"
                className="w-full h-11 px-3.5 rounded-xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white text-[14px] font-extrabold cursor-pointer"
              >
                <option value="telegram" className="text-slate-900 bg-white">
                  Telegram (V2 / Rich)
                </option>
                <option value="vk" className="text-slate-900 bg-white">
                  ВКонтакте
                </option>
                <option value="okru" className="text-slate-900 bg-white">
                  Одноклассники
                </option>
                <option value="dzen" className="text-slate-900 bg-white">
                  Дзен (RSS 2.0)
                </option>
                <option value="telegraph" className="text-slate-900 bg-white">
                  Telegraph (telegra.ph)
                </option>
                <option value="livejournal" className="text-slate-900 bg-white">
                  LiveJournal (ЖЖ)
                </option>
                <option value="bastyon" className="text-slate-900 bg-white">
                  Bastyon (Pocketnet)
                </option>
                <option value="boosty" className="text-slate-900 bg-white">
                  Boosty
                </option>
              </select>
            </div>

            {/* Desktop: gradient buttons (wrap cleanly on narrower screens) */}
            <div className="hidden sm:flex flex-wrap gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setEditorPlatform('telegram')}
                className={`flex-1 px-4 py-2.5 rounded-xl text-[14px] font-extrabold transition-all cursor-pointer border ${
                  editorPlatform === 'telegram'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-xs'
                    : 'bg-white/80 hover:bg-white text-slate-900 border-pink-300'
                }`}
              >
                Telegram (V2 / Rich)
              </button>
              <button
                type="button"
                onClick={() => setEditorPlatform('vk')}
                className={`flex-1 px-4 py-2.5 rounded-xl text-[14px] font-extrabold transition-all cursor-pointer border ${
                  editorPlatform === 'vk'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-xs'
                    : 'bg-white/80 hover:bg-white text-slate-900 border-pink-300'
                }`}
              >
                ВКонтакте
              </button>
              <button
                type="button"
                onClick={() => setEditorPlatform('okru')}
                className={`flex-1 px-4 py-2.5 rounded-xl text-[14px] font-extrabold transition-all cursor-pointer border ${
                  editorPlatform === 'okru'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-xs'
                    : 'bg-white/80 hover:bg-white text-slate-900 border-pink-300'
                }`}
              >
                Одноклассники
              </button>
              <button
                type="button"
                onClick={() => setEditorPlatform('dzen')}
                className={`flex-1 px-4 py-2.5 rounded-xl text-[14px] font-extrabold transition-all cursor-pointer border ${
                  editorPlatform === 'dzen'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-xs'
                    : 'bg-white/80 hover:bg-white text-slate-900 border-pink-300'
                }`}
              >
                Дзен
              </button>
              <button
                type="button"
                onClick={() => setEditorPlatform('telegraph')}
                className={`flex-1 px-4 py-2.5 rounded-xl text-[14px] font-extrabold transition-all cursor-pointer border ${
                  editorPlatform === 'telegraph'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-xs'
                    : 'bg-white/80 hover:bg-white text-slate-900 border-pink-300'
                }`}
              >
                Telegraph
              </button>
              <button
                type="button"
                onClick={() => setEditorPlatform('livejournal')}
                className={`flex-1 min-w-[120px] px-4 py-2.5 rounded-xl text-[14px] font-extrabold transition-all cursor-pointer border ${
                  editorPlatform === 'livejournal'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-xs'
                    : 'bg-white/80 hover:bg-white text-slate-900 border-pink-300'
                }`}
              >
                LiveJournal
              </button>
              <button
                type="button"
                onClick={() => setEditorPlatform('bastyon')}
                className={`flex-1 min-w-[120px] px-4 py-2.5 rounded-xl text-[14px] font-extrabold transition-all cursor-pointer border ${
                  editorPlatform === 'bastyon'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-xs'
                    : 'bg-white/80 hover:bg-white text-slate-900 border-pink-300'
                }`}
              >
                Bastyon
              </button>
              <button
                type="button"
                onClick={() => setEditorPlatform('boosty')}
                className={`flex-1 min-w-[120px] px-4 py-2.5 rounded-xl text-[14px] font-extrabold transition-all cursor-pointer border ${
                  editorPlatform === 'boosty'
                    ? 'bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white border-pink-400 shadow-xs'
                    : 'bg-white/80 hover:bg-white text-slate-900 border-pink-300'
                }`}
              >
                Boosty
              </button>
            </div>
          </div>
        </div>

        <Suspense fallback={<PostsSubViewFallback />}>
          {editorPlatform === 'vk' ? (
            <div className="space-y-4 min-w-0">
              <div className="flex justify-start">
                <ResponsiveActionBtn
                  icon={<ArrowLeft size={16} />}
                  label="Назад к списку постов"
                  onClick={() => {
                    setEditorPlatform('telegram');
                    setTakeStyleDraft(null);
                    setActivePostId(null);
                  }}
                  variant="outline"
                  alwaysShowLabel={true}
                />
              </div>
              <VkPostEditorTab
                key={activePostId || 'new-vk'}
                userId={String(currentUser?.id || userProfilePostsId || '16926299042')}
                initialText={activePost?.postText || activePost?.promptText || takeStyleDraft?.styleDesc || ''}
                initialMediaUrls={initialVkMedia}
                initialMediaItems={activeMediaItems}
              />
            </div>
          ) : editorPlatform === 'okru' ? (
            <div className="space-y-4 min-w-0">
              <div className="flex justify-start">
                <ResponsiveActionBtn
                  icon={<ArrowLeft size={16} />}
                  label="Назад к списку постов"
                  onClick={() => {
                    setEditorPlatform('telegram');
                    setTakeStyleDraft(null);
                    setActivePostId(null);
                  }}
                  variant="outline"
                  alwaysShowLabel={true}
                />
              </div>
              <OkPostEditorTab
                key={activePostId || 'new-ok'}
                userId={String(currentUser?.id || userProfilePostsId || '16926299042')}
                initialText={activePost?.postText || activePost?.promptText || takeStyleDraft?.styleDesc || ''}
                initialMediaUrls={initialVkMedia}
              />
            </div>
          ) : editorPlatform === 'dzen' ? (
            <div className="space-y-4 min-w-0">
              <div className="flex justify-start">
                <ResponsiveActionBtn
                  icon={<ArrowLeft size={16} />}
                  label="Назад к списку постов"
                  onClick={() => {
                    setEditorPlatform('telegram');
                    setTakeStyleDraft(null);
                    setActivePostId(null);
                  }}
                  variant="outline"
                  alwaysShowLabel={true}
                />
              </div>
              <DzenPostEditorTab
                key={activePostId || 'new-dzen'}
                userId={String(currentUser?.id || userProfilePostsId || '16926299042')}
                initialTitle={activePost?.title || ''}
                initialText={activePost?.postText || activePost?.promptText || takeStyleDraft?.styleDesc || ''}
                initialCoverUrl={initialVkMedia[0] || ''}
              />
            </div>
          ) : editorPlatform === 'telegraph' ? (
            <div className="space-y-4 min-w-0">
              <div className="flex justify-start">
                <ResponsiveActionBtn
                  icon={<ArrowLeft size={16} />}
                  label="Назад к списку постов"
                  onClick={() => {
                    setEditorPlatform('telegram');
                    setTakeStyleDraft(null);
                    setActivePostId(null);
                  }}
                  variant="outline"
                  alwaysShowLabel={true}
                />
              </div>
              <TelegraphPostEditorTab
                key={activePostId || 'new-telegraph'}
                userId={String(currentUser?.id || userProfilePostsId || '16926299042')}
                initialTitle={activePost?.title || ''}
                initialText={activePost?.postText || activePost?.promptText || takeStyleDraft?.styleDesc || ''}
                initialCoverUrl={initialVkMedia[0] || ''}
              />
            </div>
          ) : editorPlatform === 'livejournal' ? (
            <div className="space-y-4 min-w-0">
              <div className="flex justify-start">
                <ResponsiveActionBtn
                  icon={<ArrowLeft size={16} />}
                  label="Назад к списку постов"
                  onClick={() => {
                    setEditorPlatform('telegram');
                    setTakeStyleDraft(null);
                    setActivePostId(null);
                  }}
                  variant="outline"
                  alwaysShowLabel={true}
                />
              </div>
              <LjPostEditorTab
                key={activePostId || 'new-lj'}
                userId={String(currentUser?.id || userProfilePostsId || '16926299042')}
                initialTitle={activePost?.title || ''}
                initialText={activePost?.postText || activePost?.promptText || takeStyleDraft?.styleDesc || ''}
                initialCoverUrl={initialVkMedia[0] || ''}
              />
            </div>
          ) : editorPlatform === 'bastyon' ? (
            <div className="space-y-4 min-w-0">
              <div className="flex justify-start">
                <ResponsiveActionBtn
                  icon={<ArrowLeft size={16} />}
                  label="Назад к списку постов"
                  onClick={() => {
                    setEditorPlatform('telegram');
                    setTakeStyleDraft(null);
                    setActivePostId(null);
                  }}
                  variant="outline"
                  alwaysShowLabel={true}
                />
              </div>
              <BastyonPostEditorTab
                key={activePostId || 'new-bastyon'}
                userId={String(currentUser?.id || userProfilePostsId || '16926299042')}
                initialTitle={activePost?.title || ''}
                initialText={activePost?.postText || activePost?.promptText || takeStyleDraft?.styleDesc || ''}
                initialCoverUrl={initialVkMedia[0] || ''}
              />
            </div>
          ) : editorPlatform === 'boosty' ? (
            <div className="space-y-4 min-w-0">
              <div className="flex justify-start">
                <ResponsiveActionBtn
                  icon={<ArrowLeft size={16} />}
                  label="Назад к списку постов"
                  onClick={() => {
                    setEditorPlatform('telegram');
                    setTakeStyleDraft(null);
                    setActivePostId(null);
                  }}
                  variant="outline"
                  alwaysShowLabel={true}
                />
              </div>
              <BoostyPostEditorTab
                key={activePostId || 'new-boosty'}
                userId={String(currentUser?.id || userProfilePostsId || '16926299042')}
                initialTitle={activePost?.title || ''}
                initialText={activePost?.postText || activePost?.promptText || takeStyleDraft?.styleDesc || ''}
                initialCoverUrl={initialVkMedia[0] || ''}
              />
            </div>
          ) : (
            <PostTelegramEditor
              dayRequests={dayRequestsWithFallback}
              templates={templates}
              channels={channels}
              currentUser={currentUser}
              isTelegramPremium={Boolean((currentUser as any)?.isPremium || Number((currentUser as any)?.is_premium || 0) === 1)}
              onSaveDayRequest={async (req) => {
                const saved = await onSaveDayRequest(req);
                if (
                  saved &&
                  saved.id &&
                  fallbackPost &&
                  (fallbackPost.id === saved.id || fallbackPost.id === req.id)
                ) {
                  setFallbackPost(saved);
                }
                return saved;
              }}
              onDeleteDayRequest={async (id) => {
                await onDeleteDayRequest(id);
                setFallbackPost(null);
                setActivePostId(null);
              }}
              onPublishToTelegram={onPublishToTelegram}
              onSaveTemplate={onSaveTemplate}
              initialDayRequestId={activePost ? activePostId : null}
              initialTakeStyleData={activePost ? null : takeStyleDraft}
              telegramId={telegramId}
              onBackToPosts={() => {
                setTakeStyleDraft(null);
                setActivePostId(null);
              }}
              onNavigate={onNavigate}
            />
          )}
        </Suspense>
      </div>
    );
  }

  const activeWorkspaceTab: PostsWorkspaceTabKey =
    currentPath === userFeedUrl || currentPath === '/posts' || currentPath === '/posts16926299042'
      ? 'blog'
      : currentSubTab === 'neuroplan'
      ? 'neuroplan'
      : currentSubTab === 'scenarios'
      ? 'scenarios'
      : currentSubTab === 'crosspost'
      ? 'crosspost'
      : 'drafts';

  const handleWorkspaceNavigate = (targetPath: string) => {
    if (isNeuroplanPath(targetPath)) setLocalSubTab('neuroplan');
    else if (targetPath.startsWith('/scenarios')) setLocalSubTab('scenarios');
    else if (targetPath.startsWith('/crosspost')) setLocalSubTab('crosspost');
    else if (targetPath.includes('/redactor')) setLocalSubTab('posts');

    if (onNavigate) {
      onNavigate(targetPath);
    } else {
      window.history.pushState(null, '', targetPath);
    }
  };

  const pageHeadingTitle =
    currentSubTab === 'scenarios'
      ? 'Сценарии автопостинга'
      : currentSubTab === 'crosspost'
      ? 'Кросспостинг публикаций'
      : currentSubTab === 'neuroplan'
      ? 'Нейроплан контент-выходов'
      : 'Черновики публикаций';

  return (
    <div className="space-y-5 text-left min-w-0">
      {isCreatingPost && (
        <div className="fixed inset-0 z-[75] flex flex-col items-center justify-center p-4 bg-gradient-to-br from-sky-100/50 via-pink-100/50 via-orange-100/50 via-pink-100/50 to-sky-100/50 backdrop-blur-sm">
          <NeurosphereLoader
            variant="inline"
            label="Создание публикации в базе данных..."
          />
        </div>
      )}

      {createError && (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-sky-100/85 via-pink-100/85 via-orange-100/85 via-pink-100/85 to-sky-100/85 border border-rose-300 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />
            <p className="text-[14px] font-semibold text-rose-900 break-words">{createError}</p>
          </div>
          <button
            type="button"
            onClick={() => setCreateError(null)}
            className="text-rose-700 hover:text-rose-900 font-bold text-[14px] px-2 cursor-pointer"
          >
            ×
          </button>
        </div>
      )}

      {/* Единая шапка разделов: Черновики, Блог, Нейроплан, Сценарии, Кросспостинг */}
      <div className="p-[1.5px] rounded-3xl bg-gradient-to-r from-sky-400 via-pink-500 via-orange-400 via-pink-500 to-sky-400 shadow-sm">
        <div className="rounded-[22.5px] bg-gradient-to-r from-sky-100/75 via-pink-100/75 via-orange-100/75 via-pink-100/75 to-sky-100/75 backdrop-blur-md p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="p-2 rounded-2xl bg-gradient-to-r from-sky-500 via-pink-500 via-orange-500 via-pink-500 to-sky-500 text-white shadow-sm shrink-0">
                {currentSubTab === 'neuroplan' ? (
                  <Sparkles className="w-5 h-5" />
                ) : (
                  <FileText className="w-5 h-5" />
                )}
              </span>
              <h1 className="text-[18px] sm:text-[22px] font-bold bg-gradient-to-r from-sky-700 via-pink-600 via-orange-600 via-pink-600 to-sky-700 bg-clip-text text-transparent break-words">
                {pageHeadingTitle}
              </h1>
            </div>

            <div className="flex items-center gap-2">
              <AcademyHelpButton
                sectionSlug={
                  currentSubTab === 'crosspost'
                    ? 'crossposting-parser'
                    : currentSubTab === 'scenarios'
                    ? 'automation-scenarios'
                    : 'posts-v2-rich'
                }
                articleId={currentSubTab === 'neuroplan' ? 'acad_posts_2' : undefined}
                onNavigate={onNavigate}
              />
              {currentSubTab === 'posts' && (
                <ResponsiveActionBtn
                  icon={<Plus size={18} />}
                  label="Создать новый пост"
                  onClick={handleCreateNewPost}
                  variant="vivid"
                />
              )}
            </div>
          </div>

          <PostsWorkspaceNav
            activeTab={activeWorkspaceTab}
            userId={String(userProfilePostsId)}
            onNavigate={handleWorkspaceNavigate}
          />
        </div>
      </div>

      {currentSubTab === 'scenarios' && (
        <Suspense fallback={<PostsSubViewFallback />}>
          <ScenariosPage
            currentUser={currentUser}
            channels={channels}
            onRefreshPosts={onRefresh}
          />
        </Suspense>
      )}

      {currentSubTab === 'crosspost' && (
        <Suspense fallback={<PostsSubViewFallback />}>
          <FreeCrosspostingView channels={channels} currentUser={currentUser} />
        </Suspense>
      )}

      {currentSubTab === 'neuroplan' && (
        <div className="space-y-4 min-w-0">
          <NeuroplanGeneratorSection
            userId={String(userProfilePostsId)}
            selectedTemplate={neuroplanTemplate}
            onSelectTemplate={setNeuroplanTemplate}
            selectedStyle={neuroplanStyle}
            onSelectStyle={setNeuroplanStyle}
            hasRazgonAccess={hasRazgonAccess}
            neuroplanIdea={neuroplanIdea}
            onChangeNeuroplanIdea={setNeuroplanIdea}
            isGeneratingNeuroplan={isGeneratingNeuroplan}
            onGenerateTopics={handleGenerateNeuroplanTopics}
            generatedTopics={generatedTopics}
            onChangeGeneratedTopics={setGeneratedTopics}
            isApprovingNeuroplan={isApprovingNeuroplan}
            onApproveDrafts={handleApproveNeuroplanDrafts}
            onCancel={() => handleWorkspaceNavigate(userRedactorUrl)}
            neuroplanStatus={neuroplanStatus}
          />
        </div>
      )}

      {currentSubTab === 'posts' && (
        <div className="space-y-4 min-w-0">
          <PostsCardsAndTableList
            processedPosts={processedPosts}
            channels={channels}
            uniqueTopics={uniqueTopics}
            searchQuery={searchQuery}
            onChangeSearchQuery={setSearchQuery}
            selectedTopic={selectedTopic}
            onChangeSelectedTopic={setSelectedTopic}
            formatFilter={formatFilter}
            onChangeFormatFilter={setFormatFilter}
            scheduleFilter={scheduleFilter}
            onChangeScheduleFilter={setScheduleFilter}
            statusFilter={statusFilter}
            onChangeStatusFilter={setStatusFilter}
            statusCounts={statusCounts}
            sortBy={sortBy}
            onChangeSortBy={setSortBy}
            viewMode={viewMode}
            onChangeViewMode={setViewMode}
            onCreateNewPost={handleCreateNewPost}
            onSelectPost={(id) => setActivePostId(id)}
            postToCopy={postToCopy}
            onChangePostToCopy={setPostToCopy}
            isCopying={isCopying}
            onConfirmCopy={handleConfirmCopy}
            postToDelete={postToDelete}
            onChangePostToDelete={setPostToDelete}
            isDeleting={isDeleting}
            onConfirmDelete={handleConfirmDelete}
          />
        </div>
      )}

      <TariffGateModal
        isOpen={isNeuroplanGateOpen}
        onClose={() => setIsNeuroplanGateOpen(false)}
        requiredTariff="Разгон"
        featureTitle="Нейроплан (15 постов наперед)"
        description="Генерация контент-плана на 15 дней вперед по вашей теме с готовыми текстами, датами выходов и русскими промптами для обложек доступна с тарифа Разгон."
      />
    </div>
  );
}
