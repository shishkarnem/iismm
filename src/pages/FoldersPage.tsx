import React, { useState, useEffect, useMemo } from 'react';
import { FolderHeart, Layers, X } from 'lucide-react';
import { UserAccount } from '../types';
import FoldersArchiveView from '../components/folders/FoldersArchiveView';
import { ReanimateTarget } from '../components/folders/ReanimateModal';
import { DeletePromoTarget } from '../components/folders/DeletePromoModal';
import { toMskInputString, fromMskInputString, formatMskDateDisplay } from '../utils/timezones';
import { usePricingConfig } from '../hooks/usePricingConfig';
import { formatIirkyCount } from '../shared/pricingConfig';
import { FolderCard } from '../components/folders/cards/FolderCard';
import { SelectionCard } from '../components/folders/cards/SelectionCard';
import { RecruitmentCutoffWarningTarget } from '../components/folders/page/PromoSecondaryModals';
import { PromoPageHeader } from '../components/folders/page-helpers/PromoPageHeader';
import { PromoPageModalsStack } from '../components/folders/page-helpers/PromoPageModalsStack';
import {
  apiFetchFolders,
  apiFetchSelections,
  apiFetchInvitations,
  apiRespondInvitation,
  apiDeletePromo,
  apiSaveFolderLink,
  apiFolderLifecycle,
  apiSetFolderParticipantStatus,
  apiSaveCustomTime,
  apiSaveSponsor,
  apiSaveSelectionChannelEdit,
  apiJoinFolder,
  apiLeaveFolder,
  apiJoinSelection,
  apiLeaveSelection,
  apiRejectParticipantOrChannel
} from '../components/folders/page-helpers/promoPageApi';
import { isValidTelegramFolderLink } from '../shared/promoLifecycle';

interface FoldersPageProps {
  currentUser: UserAccount;
  channels: any[];
  currentPath?: string;
  onNavigate: (path: string) => void;
  onRefreshUser?: () => void;
}

export default function FoldersPage({
  currentUser,
  channels = [],
  currentPath = '/folders',
  onNavigate,
  onRefreshUser
}: FoldersPageProps) {
  const { pricing } = usePricingConfig(currentUser?.id);
  const pf = pricing.promoAndFolders;
  const joinSelectionTotalCost = pf.selectionJoin + pf.selectionModeration;

  const [activeTab, setActiveTab] = useState<'folders' | 'selections' | 'archive'>('folders');
  const [reanimateModalTarget, setReanimateModalTarget] = useState<ReanimateTarget | null>(null);
  const [deletePromoTarget, setDeletePromoTarget] = useState<DeletePromoTarget | null>(null);
  const [isDeletingPromo, setIsDeletingPromo] = useState(false);
  const [cutoffWarning, setCutoffWarning] = useState<RecruitmentCutoffWarningTarget | null>(null);
  const [pendingInvitations, setPendingInvitations] = useState<{ folders: any[]; selections: any[] }>({ folders: [], selections: [] });
  const [toastSuccess, setToastSuccess] = useState<string | null>(null);

  const [selectedCategory, setSelectedCategory] = useState<string>('Все');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewScope, setViewScope] = useState<'all' | 'my_organized' | 'joined'>('all');
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const [folders, setFolders] = useState<any[]>([]);
  const [selections, setSelections] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const [isCreateFolderModalOpen, setIsCreateFolderModalOpen] = useState(false);
  const [isEditFolderModalOpen, setIsEditFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<any | null>(null);
  const [isPreviewFolderModalOpen, setIsPreviewFolderModalOpen] = useState(false);
  const [previewFolder, setPreviewFolder] = useState<any | null>(null);

  const [isCreateSelectionModalOpen, setIsCreateSelectionModalOpen] = useState(false);
  const [isEditSelectionModalOpen, setIsEditSelectionModalOpen] = useState(false);
  const [editingSelection, setEditingSelection] = useState<any | null>(null);
  const [isPreviewSelectionModalOpen, setIsPreviewSelectionModalOpen] = useState(false);
  const [previewSelection, setPreviewSelection] = useState<any | null>(null);

  const [isEditChannelModalOpen, setIsEditChannelModalOpen] = useState(false);
  const [editingChannelTarget, setEditingChannelTarget] = useState<any | null>(null);
  const [editingChannelText, setEditingChannelText] = useState('');
  const [editingChannelAvatar, setEditingChannelAvatar] = useState('');
  const [isSavingChannelEdit, setIsSavingChannelEdit] = useState(false);

  const [isJoinFolderModalOpen, setIsJoinFolderModalOpen] = useState(false);
  const [selectedChannelIdsForFolder, setSelectedChannelIdsForFolder] = useState<string[]>([]);
  const [isChannelDropdownOpen, setIsChannelDropdownOpen] = useState(false);
  const [channelSearchQuery, setChannelSearchQuery] = useState('');
  const [isSubmittingJoinFolder, setIsSubmittingJoinFolder] = useState(false);

  const [isLeaveFolderModalOpen, setIsLeaveFolderModalOpen] = useState(false);
  const [leaveTargetFolder, setLeaveTargetFolder] = useState<any | null>(null);
  const [leaveTargetParticipant, setLeaveTargetParticipant] = useState<any | null>(null);
  const [isLeavingFolder, setIsLeavingFolder] = useState(false);

  const [isJoinSelectionModalOpen, setIsJoinSelectionModalOpen] = useState(false);
  const [selectedChannelIdForSelection, setSelectedChannelIdForSelection] = useState('');
  const [selChannelPromoText, setSelChannelPromoText] = useState('');
  const [selChannelAvatarUrl, setSelChannelAvatarUrl] = useState('');
  const [isAiGeneratingChannelPromo, setIsAiGeneratingChannelPromo] = useState(false);
  const [isAiGeneratingChannelAvatar, setIsAiGeneratingChannelAvatar] = useState(false);
  const [isSubmittingJoinSelection, setIsSubmittingJoinSelection] = useState(false);

  const [isLeaveSelectionModalOpen, setIsLeaveSelectionModalOpen] = useState(false);
  const [leaveTargetSelection, setLeaveTargetSelection] = useState<any | null>(null);
  const [leaveTargetSelectionChannel, setLeaveTargetSelectionChannel] = useState<any | null>(null);
  const [isLeavingSelection, setIsLeavingSelection] = useState(false);

  const [isContactAuthorModalOpen, setIsContactAuthorModalOpen] = useState(false);
  const [isCustomTimeModalOpen, setIsCustomTimeModalOpen] = useState(false);
  const [customTimeInput, setCustomTimeInput] = useState('');
  const [customRepeatTimeInput, setCustomRepeatTimeInput] = useState('');
  const [isSavingCustomTime, setIsSavingCustomTime] = useState(false);

  const [isSponsorModalOpen, setIsSponsorModalOpen] = useState(false);
  const [sponsorTargetParticipant, setSponsorTargetParticipant] = useState<any | null>(null);
  const [sponsorTargetFolder, setSponsorTargetFolder] = useState<any | null>(null);
  const [isSponsorActive, setIsSponsorActive] = useState(false);
  const [sponsorSkipPosting, setSponsorSkipPosting] = useState(false);
  const [isSavingSponsor, setIsSavingSponsor] = useState(false);

  const [isFolderInfoModalOpen, setIsFolderInfoModalOpen] = useState(false);
  const [infoModalFolder, setInfoModalFolder] = useState<any | null>(null);

  const [expandedRules, setExpandedRules] = useState<Record<string, boolean>>({});
  const [expandedAuthorZone, setExpandedAuthorZone] = useState<Record<string, boolean>>({});
  const [expandedSelectionChannels, setExpandedSelectionChannels] = useState<Record<string, boolean>>({});

  const [isRejectModalOpen, setIsRejectModalOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [isSelectionResultsModalOpen, setIsSelectionResultsModalOpen] = useState(false);
  const [resultsData, setResultsData] = useState<any | null>(null);
  const [isLoadingResults, setIsLoadingResults] = useState(false);
  const [channelDetailModal, setChannelDetailModal] = useState<{ channel: any; selection: any } | null>(null);

  const [selectedTargetItem, setSelectedTargetItem] = useState<any | null>(null);
  const [selectedParticipantTarget, setSelectedParticipantTarget] = useState<any | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const triggerRefresh = () => setRefreshTrigger((prev) => prev + 1);
  const showStatus = (text: string, type: 'success' | 'error' = 'success') => {
    setStatusMessage({ text, type });
    setTimeout(() => setStatusMessage(null), 5000);
  };

  const fetchFolders = async () => {
    try {
      setIsLoading(true);
      const data = await apiFetchFolders(String(currentUser?.id || ''));
      if (data.success && Array.isArray(data.folders)) setFolders(data.folders);
    } catch (err) {
      console.error('Error fetching folders:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchSelections = async () => {
    try {
      setIsLoading(true);
      const data = await apiFetchSelections(String(currentUser?.id || ''));
      if (data.success && Array.isArray(data.selections)) setSelections(data.selections);
    } catch (err) {
      console.error('Error fetching selections:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchInvitations = async () => {
    const curId = String(currentUser?.id || '').trim();
    if (!curId) return;
    try {
      setPendingInvitations(await apiFetchInvitations(curId));
    } catch (e) {
      console.error('Error fetching invitations:', e);
    }
  };

  const handleRespondInvitation = async (action: 'confirm' | 'decline', type: 'folder' | 'selection', id: string, subId: string) => {
    const curId = String(currentUser?.id || '').trim();
    await apiRespondInvitation(action, type, id, subId, curId);
    setPendingInvitations((prev) => ({
      folders: type === 'folder' ? prev.folders.filter((f: any) => String(f.participant_id) !== String(subId)) : prev.folders,
      selections: type === 'selection' ? prev.selections.filter((s: any) => String(s.chan_id) !== String(subId)) : prev.selections
    }));
    setToastSuccess(
      action === 'confirm'
        ? 'Участие успешно подтверждено! Канал активен и отображается в календаре.'
        : 'Приглашение отклонено.'
    );
    triggerRefresh();
    fetchInvitations();
  };

  useEffect(() => {
    if (activeTab === 'folders') fetchFolders();
    else if (activeTab === 'selections') fetchSelections();
    else {
      fetchFolders();
      fetchSelections();
    }
    fetchInvitations();
  }, [activeTab, refreshTrigger]);

  useEffect(() => {
    try {
      const searchPart = currentPath && currentPath.includes('?') ? currentPath.slice(currentPath.indexOf('?')) : window.location.search;
      const params = new URLSearchParams(searchPart || '');
      const tabParam = (params.get('tab') || '').trim().toLowerCase();
      const scopeParam = (params.get('scope') || '').trim().toLowerCase();
      if (tabParam === 'folders' || tabParam === 'selections' || tabParam === 'archive') setActiveTab(tabParam);
      else if (params.get('selectionId')) setActiveTab('selections');
      else if (params.get('folderId')) setActiveTab('folders');
      if (scopeParam === 'all' || scopeParam === 'my_organized' || scopeParam === 'joined') setViewScope(scopeParam);
      const confFolderId = params.get('confirmFolderId'), pId = params.get('pId');
      if (confFolderId && pId) handleRespondInvitation('confirm', 'folder', confFolderId, pId).catch(() => null);
      const confSelId = params.get('confirmSelectionId'), chanId = params.get('chanId');
      if (confSelId && chanId) handleRespondInvitation('confirm', 'selection', confSelId, chanId).catch(() => null);
    } catch {}
  }, [currentPath]);

  const isItemOrganizer = (item: any) => {
    if (!item) return false;
    const curId = String(currentUser?.id || '').trim();
    const curTgId = String(currentUser?.telegramId || '').trim();
    if (curId && item.author_id && curId === String(item.author_id).trim()) return true;
    if (curTgId && ((item.author_telegram_id && curTgId === String(item.author_telegram_id).trim()) || (item.author_id && curTgId === String(item.author_id).trim()))) return true;
    const curUname = (currentUser?.telegramUsername || currentUser?.username || '').toLowerCase().replace('@', '').trim();
    const itemUname = (item.author_username || '').toLowerCase().replace('@', '').trim();
    if (curUname && itemUname && curUname === itemUname) return true;
    const role = (currentUser?.role || '').toLowerCase();
    return role === 'admin' || role === 'superadmin' || Boolean(currentUser?.isAdmin);
  };

  const isUserChannel = (p: any) => {
    if (!p) return false;
    const curId = String(currentUser?.id || '').trim();
    const curTgId = String(currentUser?.telegramId || '').trim();
    const chanUserId = String(p.user_id || '').trim();
    if ((curId && chanUserId === curId) || (curTgId && chanUserId === curTgId)) return true;
    const cleanTargetUname = (p.channel_username || '').toLowerCase().replace('@', '').trim();
    return Array.isArray(channels) && channels.some((ch) =>
      (p.channel_id && String(ch.id) === String(p.channel_id)) ||
      (ch.username && cleanTargetUname && String(ch.username).toLowerCase().replace('@', '').trim() === cleanTargetUname)
    );
  };

  const filteredFolders = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return folders.filter((f) => {
      const matchCat = selectedCategory === 'Все' || (Array.isArray(f.categories) && f.categories.includes(selectedCategory));
      const matchSearch = !q || f.title?.toLowerCase().includes(q) || f.post_text?.toLowerCase().includes(q) || f.author_name?.toLowerCase().includes(q);
      const matchScope = viewScope === 'my_organized' ? isItemOrganizer(f) : viewScope === 'joined' ? Boolean(f.userJoined) || (Array.isArray(f.participants) && f.participants.some((p: any) => isUserChannel(p))) : true;
      return f.status !== 'archived' && matchCat && matchSearch && matchScope;
    });
  }, [folders, selectedCategory, searchQuery, viewScope, currentUser]);

  const filteredSelections = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return selections.filter((s) => {
      const matchCat = selectedCategory === 'Все' || (Array.isArray(s.categories) && s.categories.includes(selectedCategory));
      const matchSearch = !q || s.title?.toLowerCase().includes(q) || s.header_title?.toLowerCase().includes(q) || s.author_name?.toLowerCase().includes(q);
      const matchScope = viewScope === 'my_organized' ? isItemOrganizer(s) : viewScope === 'joined' ? Boolean(s.userJoined) || (Array.isArray(s.channels) && s.channels.some((c: any) => isUserChannel(c))) : true;
      return s.status !== 'archived' && matchCat && matchSearch && matchScope;
    });
  }, [selections, selectedCategory, searchQuery, viewScope, currentUser]);

  const handleConfirmDeletePromo = async () => {
    if (!deletePromoTarget || isDeletingPromo) return;
    try {
      setIsDeletingPromo(true);
      const { ok, data } = await apiDeletePromo(deletePromoTarget.type, deletePromoTarget.id, currentUser?.id);
      if (!ok) return showStatus(data.error || 'Ошибка при удалении', 'error');
      if (deletePromoTarget.type === 'folder') setFolders((prev) => prev.filter((f) => f.id !== deletePromoTarget.id));
      else setSelections((prev) => prev.filter((s) => s.id !== deletePromoTarget.id));
      setToastSuccess(deletePromoTarget.type === 'folder' ? 'Папка удалена, участникам отправлено уведомление.' : 'Подборка удалена, участникам отправлено уведомление.');
      setDeletePromoTarget(null);
      triggerRefresh();
    } catch (err: any) {
      showStatus(err.message || 'Ошибка сети при удалении', 'error');
    } finally {
      setIsDeletingPromo(false);
    }
  };

  const handleSaveFolderLink = async (folderId: string, link: string): Promise<boolean> => {
    const clean = link.trim();
    if (!isValidTelegramFolderLink(clean)) {
      showStatus('Укажите корректную ссылку Telegram-папки (https://t.me/addlist/...)', 'error');
      return false;
    }
    try {
      const { ok, data } = await apiSaveFolderLink(folderId, clean, currentUser?.id);
      if (!ok) {
        showStatus(data.error || 'Ошибка сохранения ссылки', 'error');
        return false;
      }
      showStatus(data.message || 'Ссылка сохранена! Статус обновлён на «Папка готова», все макросы подставлены.');
      triggerRefresh();
      return true;
    } catch (err: any) {
      showStatus(err.message || 'Ошибка сети', 'error');
      return false;
    }
  };

  const handleCloseRecruitment = async (folder: any) => {
    try {
      const { ok, data } = await apiFolderLifecycle(folder.id, 'close-recruitment', currentUser?.id);
      if (!ok) {
        if (data.needsRescheduleOrDelete) {
          setCutoffWarning({
            folder,
            error: data.error || 'Недостаточно каналов для закрытия набора.',
            acceptedCount: Number(data.acceptedCount ?? folder.participantsCount ?? 0),
            minParticipants: Number(data.minParticipants ?? folder.min_participants ?? 10)
          });
          return;
        }
        return showStatus(data.error || 'Не удалось завершить набор', 'error');
      }
      showStatus(data.message || 'Набор закрыт! Список участников отправлен вам в Telegram.');
      triggerRefresh();
    } catch (err: any) {
      showStatus(err.message || 'Ошибка сети', 'error');
    }
  };

  const handleReopenRecruitment = async (folder: any) => {
    try {
      const { ok, data } = await apiFolderLifecycle(folder.id, 'reopen-recruitment', currentUser?.id);
      if (!ok) return showStatus(data.error || 'Не удалось возобновить набор', 'error');
      showStatus(data.message || 'Набор участников снова открыт!');
      triggerRefresh();
    } catch (err: any) {
      showStatus(err.message || 'Ошибка сети', 'error');
    }
  };

  const handlePostponeWeek = async (folder: any) => {
    try {
      const { ok, data } = await apiFolderLifecycle(folder.id, 'postpone-week', currentUser?.id);
      if (!ok) return showStatus(data.error || 'Не удалось перенести дату', 'error');
      showStatus(data.message || 'Дата выхода перенесена на 1 неделю (+7 дней), участники уведомлены.');
      triggerRefresh();
    } catch (err: any) {
      showStatus(err.message || 'Ошибка сети', 'error');
    }
  };

  const handleApproveParticipant = async (folderId: string, participantId: string) => {
    try {
      const { ok, data } = await apiSetFolderParticipantStatus(folderId, participantId, { status: 'accepted' }, currentUser?.id);
      if (!ok) return showStatus(data.error || 'Не удалось одобрить участника', 'error');
      showStatus('Участник одобрен');
      triggerRefresh();
    } catch (err: any) {
      showStatus(err.message || 'Ошибка сети', 'error');
    }
  };

  const getCustomTimeValidationError = (inputMskStr: string, baseIso: string | undefined | null, label: string): string | null => {
    if (!inputMskStr || !baseIso) return null;
    const baseMs = new Date(baseIso).getTime();
    const targetMs = new Date(fromMskInputString(inputMskStr)).getTime();
    if (isNaN(baseMs) || isNaN(targetMs)) return `${label}: укажите корректную дату и время.`;
    const diffHours = (targetMs - baseMs) / (3600 * 1000);
    if (diffHours < -0.01) return `${label}: выбранное время раньше даты общего сбора (${formatMskDateDisplay(baseIso).fullStr}). Допустим перенос только вперёд (от 0 до +24 часов).`;
    if (diffHours > 24.01) return `${label}: превышен лимит в 24 часа (+${diffHours.toFixed(1)} ч.). Максимум до ${formatMskDateDisplay(new Date(baseMs + 24 * 3600 * 1000).toISOString()).fullStr}.`;
    return null;
  };

  const handleSaveCustomTime = async () => {
    if (!selectedTargetItem || !selectedParticipantTarget) return;
    const mainErr = getCustomTimeValidationError(customTimeInput, selectedTargetItem.scheduled_at, 'Основной пост');
    const repeatErr = selectedTargetItem.repeat_post_enabled === 1 && selectedTargetItem.repeat_scheduled_at
      ? getCustomTimeValidationError(customRepeatTimeInput, selectedTargetItem.repeat_scheduled_at, 'Повторный пост')
      : null;
    if (mainErr || repeatErr) return showStatus(mainErr || repeatErr || 'Превышен допустимый интервал в 24 часа', 'error');
    try {
      setIsSavingCustomTime(true);
      await apiSaveCustomTime(Boolean(selectedTargetItem.channels || selectedTargetItem.header_title), selectedTargetItem.id, selectedParticipantTarget.id, {
        userId: currentUser?.id || currentUser?.telegramId || '',
        customPublishTime: customTimeInput ? fromMskInputString(customTimeInput) : null,
        customRepeatPublishTime: customRepeatTimeInput ? fromMskInputString(customRepeatTimeInput) : null
      });
      showStatus('Персональное время выхода поста успешно сохранено');
      setIsCustomTimeModalOpen(false);
      triggerRefresh();
    } catch (err: any) {
      showStatus(err.message, 'error');
    } finally {
      setIsSavingCustomTime(false);
    }
  };

  const handleSaveSponsor = async (isSponsor: boolean, skipPosting: boolean) => {
    if (!sponsorTargetFolder || !sponsorTargetParticipant) return;
    try {
      setIsSavingSponsor(true);
      await apiSaveSponsor(sponsorTargetFolder.id, sponsorTargetParticipant.id, isSponsor, skipPosting, currentUser?.id);
      showStatus(isSponsor ? 'Каналу присвоен статус Спонсор!' : 'Статус Спонсор отключен');
      setIsSponsorModalOpen(false);
      triggerRefresh();
    } catch (err: any) {
      showStatus(err.message, 'error');
    } finally {
      setIsSavingSponsor(false);
    }
  };

  const handleOpenEditChannel = (channelRecord: any, selection: any) => {
    setSelectedTargetItem(selection);
    setEditingChannelTarget(channelRecord);
    setEditingChannelText(channelRecord.promo_text || '');
    setEditingChannelAvatar(channelRecord.channel_avatar_url || '');
    setIsEditChannelModalOpen(true);
  };

  const handleSaveEditChannel = async () => {
    if (!editingChannelTarget || !selectedTargetItem) return;
    if (!editingChannelText.trim()) return showStatus('Текст описания не может быть пустым', 'error');
    try {
      setIsSavingChannelEdit(true);
      const data = await apiSaveSelectionChannelEdit(selectedTargetItem.id, editingChannelTarget.id, {
        userId: currentUser?.id,
        promoText: editingChannelText.trim(),
        channelAvatarUrl: editingChannelAvatar,
        promoImages: editingChannelAvatar ? [editingChannelAvatar] : undefined
      });
      if (data.success) {
        showStatus(`Описание канала обновлено и прошло модерацию (списано: ${formatIirkyCount(pf.selectionEdit)})`);
        setIsEditChannelModalOpen(false);
        setEditingChannelTarget(null);
        triggerRefresh();
        onRefreshUser?.();
      } else showStatus(data.error || 'Ошибка модерации текста', 'error');
    } catch (err: any) {
      showStatus(err.message, 'error');
    } finally {
      setIsSavingChannelEdit(false);
    }
  };

  const handleOpenJoinSelectionModal = (selection: any) => {
    setSelectedTargetItem(selection);
    const selChans = Array.isArray(selection.channels) ? selection.channels : [];
    const activeIds = selChans.filter((c: any) => c.status === 'active').map((c: any) => String(c.channel_id));
    const ch = channels.find((c) => !activeIds.includes(String(c.id))) || channels[0];
    if (ch) {
      const existingRec = selChans.find((c: any) => String(c.channel_id) === String(ch.id));
      setSelectedChannelIdForSelection(String(ch.id));
      setSelChannelAvatarUrl(existingRec?.channel_avatar_url || ch.photoUrl || ch.avatarUrl || '');
      setSelChannelPromoText(String(existingRec?.promo_text || ch.description || ch.bio || '').trim().slice(0, 200));
    } else {
      setSelectedChannelIdForSelection('');
      setSelChannelAvatarUrl('');
      setSelChannelPromoText('');
    }
    setIsJoinSelectionModalOpen(true);
  };

  const handleOpenLeaveSelectionModal = (selection: any, targetChannel?: any) => {
    setSelectedTargetItem(selection);
    setLeaveTargetSelection(selection);
    const activeChans = (selection.channels || []).filter((c: any) => c.status === 'active');
    const myChans = activeChans.filter((c: any) => isUserChannel(c));
    setLeaveTargetSelectionChannel(targetChannel || myChans[0] || (isItemOrganizer(selection) ? activeChans[0] : null));
    setIsLeaveSelectionModalOpen(true);
  };

  const handleConfirmLeaveSelection = async () => {
    if (!leaveTargetSelection || !leaveTargetSelectionChannel) return;
    try {
      setIsLeavingSelection(true);
      const data = await apiLeaveSelection(leaveTargetSelection.id, leaveTargetSelectionChannel.id, currentUser?.id);
      if (data.success) {
        showStatus('Канал успешно удален из базы данных подборки');
        setIsLeaveSelectionModalOpen(false);
        setLeaveTargetSelection(null);
        setLeaveTargetSelectionChannel(null);
        triggerRefresh();
        onRefreshUser?.();
      } else showStatus(data.error || 'Ошибка при удалении канала', 'error');
    } catch (err: any) {
      showStatus(err.message, 'error');
    } finally {
      setIsLeavingSelection(false);
    }
  };

  const handleOpenJoinFolderModal = (folder: any) => {
    setSelectedTargetItem(folder);
    const inIds = (folder.participants || []).filter((p: any) => !['left', 'invited', 'declined'].includes(p.status)).map((p: any) => String(p.channel_id));
    const available = channels.filter((c) => !inIds.includes(String(c.id)));
    const firstEligible = available.find((c) => (c.subscribers || c.subscribersCount || 0) >= Number(folder.min_subscribers || 0));
    setSelectedChannelIdsForFolder(firstEligible ? [String(firstEligible.id)] : available[0] ? [String(available[0].id)] : channels[0] ? [String(channels[0].id)] : []);
    setChannelSearchQuery('');
    setIsChannelDropdownOpen(false);
    setIsJoinFolderModalOpen(true);
  };

  const handleJoinFolder = async () => {
    if (!selectedTargetItem || selectedChannelIdsForFolder.length === 0) return showStatus('Выберите хотя бы один канал из выпадающего списка', 'error');
    const selectedChannels = channels.filter((c) => selectedChannelIdsForFolder.includes(String(c.id)));
    if (selectedChannels.length === 0) return showStatus('Выбранные каналы не найдены в системе', 'error');
    try {
      setIsSubmittingJoinFolder(true);
      const data = await apiJoinFolder(selectedTargetItem.id, {
        userId: currentUser?.id,
        channels: selectedChannels.map((ch) => ({
          channelId: ch.id,
          channelName: ch.name || ch.title,
          channelUsername: ch.username || ch.telegramUsername,
          subscribersCount: ch.subscribers || ch.subscribersCount || 0,
          avatarUrl: ch.photoUrl || ch.avatarUrl
        }))
      });
      if (data.success) {
        showStatus(selectedChannels.length === 1 ? 'Канал успешно добавлен в папку!' : `Успешно добавлено каналов в папку: ${data.count || selectedChannels.length}!`);
        setIsJoinFolderModalOpen(false);
        setIsChannelDropdownOpen(false);
        triggerRefresh();
        fetchInvitations();
      } else showStatus(data.error || 'Ошибка при вступлении в папку', 'error');
    } catch (err: any) {
      showStatus(err.message || 'Ошибка сети', 'error');
    } finally {
      setIsSubmittingJoinFolder(false);
    }
  };

  const handleOpenLeaveModal = (folder: any, participant?: any) => {
    setLeaveTargetFolder(folder);
    setLeaveTargetParticipant(participant || (folder.participants || []).find((p: any) => isUserChannel(p)) || folder.userParticipant);
    setIsLeaveFolderModalOpen(true);
  };

  const handleConfirmLeave = async () => {
    if (!leaveTargetFolder) return;
    try {
      setIsLeavingFolder(true);
      const data = await apiLeaveFolder(leaveTargetFolder.id, {
        userId: currentUser?.id,
        channelId: leaveTargetParticipant?.channel_id,
        participantId: leaveTargetParticipant?.id
      }, currentUser?.id);
      if (data.success) {
        showStatus('Канал успешно удален из базы данных и папки');
        setIsLeaveFolderModalOpen(false);
        setLeaveTargetFolder(null);
        setLeaveTargetParticipant(null);
        triggerRefresh();
      } else showStatus(data.error || 'Ошибка при выходе из папки', 'error');
    } catch (err: any) {
      showStatus(err.message || 'Ошибка сети', 'error');
    } finally {
      setIsLeavingFolder(false);
    }
  };

  useEffect(() => {
    if (!selectedChannelIdForSelection) return;
    const ch = channels.find((c) => String(c.id) === String(selectedChannelIdForSelection));
    if (!ch) return;
    const initialAvatar = ch.photoUrl || ch.avatarUrl || '';
    setSelChannelAvatarUrl(initialAvatar);
    const cleanHandle = (ch.username || ch.name || '').replace(/^@/, '');
    if (cleanHandle && (!initialAvatar.startsWith('https://file.pro-talk.ru/tgf/') || initialAvatar.includes('/channel-avatar/'))) {
      fetch(`/api/channel-avatar-url/${encodeURIComponent(cleanHandle)}?fallback=${encodeURIComponent(initialAvatar)}`)
        .then((r) => r.json())
        .then((d) => { if (d.url?.startsWith('https://file.pro-talk.ru/tgf/')) setSelChannelAvatarUrl(d.url); })
        .catch(() => {});
    }
    if (!selChannelPromoText) setSelChannelPromoText((ch.description || `Канал «${ch.name || 'Эксперт'}». Полезный контент и актуальные посты каждый день.`).slice(0, 195));
  }, [selectedChannelIdForSelection]);

  const handleGenerateChannelPromoAi = async () => {
    const ch = channels.find((c) => String(c.id) === String(selectedChannelIdForSelection));
    try {
      setIsAiGeneratingChannelPromo(true);
      const res = await fetch('/api/promo/generate-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: currentUser?.id, type: 'selection_promo', channelName: ch?.name || 'Авторский канал', category: selectedTargetItem?.categories?.[0] || 'Бизнес' })
      });
      const data = await res.json();
      if (data.success && data.text) {
        setSelChannelPromoText(data.text);
        showStatus(`Описание канала сгенерировано (списано: ${formatIirkyCount(pf.promoAiText)})`);
        onRefreshUser?.();
      } else showStatus(data.error || 'Ошибка генерации', 'error');
    } catch (err: any) {
      showStatus(err.message, 'error');
    } finally {
      setIsAiGeneratingChannelPromo(false);
    }
  };

  const handleGenerateChannelImageAi = async () => {
    const ch = channels.find((c) => String(c.id) === String(selectedChannelIdForSelection));
    try {
      setIsAiGeneratingChannelAvatar(true);
      const res = await fetch('/api/protalk/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imagePrompt: `Яркий стильный аватар/иллюстрация для Telegram канала: ${ch?.name || 'Экспертный блог'}. Тематика: ${selectedTargetItem?.categories?.join(', ')}. Высокое качество.`, userId: currentUser?.id, prefix: 'sel_chan_img' })
      });
      const data = await res.json();
      if (data.imageUrl || data.url) {
        setSelChannelAvatarUrl(data.imageUrl || data.url);
        showStatus(`Изображение для карточки сгенерировано (списано: ${formatIirkyCount(data.costIirky !== undefined ? Number(data.costIirky) : pricing.imageModels.func_621)})`);
        onRefreshUser?.();
      } else showStatus(data.error || 'Ошибка генерации картинки', 'error');
    } catch (err: any) {
      showStatus(err.message, 'error');
    } finally {
      setIsAiGeneratingChannelAvatar(false);
    }
  };

  const handleJoinSelection = async () => {
    if (!selectedTargetItem || !selectedChannelIdForSelection) return showStatus('Выберите канал для участия в подборке', 'error');
    const cleanPromoText = selChannelPromoText.trim().slice(0, 200);
    if (!cleanPromoText) return showStatus('Заполните описание канала (до 200 символов)', 'error');
    const ch = channels.find((c) => String(c.id) === String(selectedChannelIdForSelection));
    const effectiveUserId = String(currentUser?.id || currentUser?.telegramId || '').trim();
    if (!ch || !effectiveUserId) return showStatus('Не удалось определить канал или пользователя.', 'error');
    try {
      setIsSubmittingJoinSelection(true);
      const data = await apiJoinSelection(selectedTargetItem.id, {
        userId: effectiveUserId,
        channelId: ch.id,
        channelName: ch.name || ch.title || ch.username || 'Канал',
        channelUsername: ch.username || ch.telegramUsername || '',
        channelAvatarUrl: selChannelAvatarUrl,
        promoText: cleanPromoText,
        subscribersCount: ch.subscribers || ch.subscribersCount || 0
      });
      if (data.success) {
        showStatus('Канал успешно прошел модерацию функцией 763 и добавлен в подборку!');
        setIsJoinSelectionModalOpen(false);
        triggerRefresh();
        fetchInvitations();
        onRefreshUser?.();
      } else showStatus(data.error || 'Ошибка при вступлении в подборку', 'error');
    } catch (err: any) {
      showStatus(err.message, 'error');
    } finally {
      setIsSubmittingJoinSelection(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!selectedParticipantTarget || !selectedTargetItem) return;
    try {
      const data = await apiRejectParticipantOrChannel(activeTab === 'folders', selectedTargetItem.id, selectedParticipantTarget.id, rejectReason.trim() || 'Отклонено организатором', currentUser?.id);
      if (data.success) {
        showStatus('Участник отклонен с отправкой комментария в Telegram');
        setIsRejectModalOpen(false);
        setRejectReason('');
        triggerRefresh();
      } else showStatus(data.error || 'Ошибка', 'error');
    } catch (err: any) {
      showStatus(err.message, 'error');
    }
  };

  const handleOpenResults = async (selection: any) => {
    setSelectedTargetItem(selection);
    setIsSelectionResultsModalOpen(true);
    setIsLoadingResults(true);
    try {
      const data = await (await fetch(`/api/promo-selections/${selection.id}/results`)).json();
      if (data.success) setResultsData(data);
    } catch (err) {
      console.error('Error fetching results:', err);
    } finally {
      setIsLoadingResults(false);
    }
  };

  const handleFinalizeResults = async (selectionId: string) => {
    try {
      const data = await (await fetch(`/api/promo-selections/${selectionId}/finalize-results`, { method: 'POST' })).json();
      if (data.success) {
        showStatus('Итоги подборки зафиксированы! Всем участникам отправлен отчет в личку Telegram.');
        handleOpenResults(selectedTargetItem);
        triggerRefresh();
      }
    } catch (err: any) {
      showStatus(err.message, 'error');
    }
  };

  const getInviteUrl = (type: 'folder' | 'selection', item: any) =>
    `${window.location.origin}/folders?type=${type}&id=${item.id}&ref=${currentUser?.telegramId || currentUser?.id || '169262990'}`;
  const getTmaInviteUrl = (type: 'folder' | 'selection', item: any) =>
    `https://t.me/IIrkiBot/app?startapp=${type === 'folder' ? 'f' : 's'}_${item.id}_${currentUser?.telegramId || currentUser?.id || '169262990'}`;
  const copyToClipboard = (text: string, msg = 'Ссылка скопирована') => {
    navigator.clipboard.writeText(text);
    showStatus(msg);
  };

  return (
    <div className="w-full min-h-screen pb-24 md:pb-12 text-slate-800">
      {statusMessage && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-50 max-w-md w-11/12">
          <div className={`p-4 rounded-2xl shadow-xl backdrop-blur-md border text-[14px] font-bold flex items-center justify-between gap-3 ${statusMessage.type === 'error' ? 'bg-rose-50/95 border-rose-300 text-rose-800' : 'bg-gradient-to-r from-sky-50/95 via-pink-50/95 via-orange-50/95 via-pink-50/95 to-sky-50/95 border-pink-300 text-slate-800'}`}>
            <span className="break-words">{statusMessage.text}</span>
            <button type="button" onClick={() => setStatusMessage(null)} className="p-1 text-slate-500 hover:text-slate-800 cursor-pointer"><X className="w-4 h-4" /></button>
          </div>
        </div>
      )}

      <PromoPageHeader
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isLoading={isLoading}
        onRefresh={triggerRefresh}
        onCreateFolder={() => setIsCreateFolderModalOpen(true)}
        onCreateSelection={() => setIsCreateSelectionModalOpen(true)}
        onNavigate={onNavigate}
        pendingInvitations={pendingInvitations}
        onConfirmInvitation={(t, i, s) => handleRespondInvitation('confirm', t, i, s)}
        onDeclineInvitation={(t, i, s) => handleRespondInvitation('decline', t, i, s)}
        toastSuccess={toastSuccess}
        onClearToast={() => setToastSuccess(null)}
        channels={channels}
        viewScope={viewScope}
        setViewScope={setViewScope}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        selectedCategory={selectedCategory}
        setSelectedCategory={setSelectedCategory}
      />

      {activeTab === 'folders' && (
        <div className="space-y-4">
          {filteredFolders.length === 0 ? (
            <div className="p-8 text-center rounded-3xl bg-gradient-to-r from-sky-50/60 via-pink-50/60 via-orange-50/60 via-pink-50/60 to-sky-50/60 backdrop-blur-md border border-pink-200/80">
              <FolderHeart className="w-12 h-12 mx-auto text-pink-400 mb-3" />
              <h3 className="text-base font-bold text-slate-800">Папки не найдены</h3>
              <p className="text-[14px] text-slate-600 mt-1 max-w-md mx-auto">Создайте первую папку для взаимопиара каналов вашей тематики или измените критерии фильтра</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 w-full">
              {filteredFolders.map((folder) => (
                <FolderCard
                  key={folder.id}
                  folder={folder}
                  isAuthor={isItemOrganizer(folder)}
                  hasAnyUserChannels={channels.length > 0}
                  isRulesExpanded={Boolean(expandedRules[folder.id])}
                  isParticipantsExpanded={Boolean(expandedAuthorZone[folder.id])}
                  isUserChannel={isUserChannel}
                  currentUserId={String(currentUser?.id || '')}
                  onToggleRules={(id) => setExpandedRules((p) => ({ ...p, [id]: !p[id] }))}
                  onToggleParticipants={(id) => setExpandedAuthorZone((p) => ({ ...p, [id]: !p[id] }))}
                  onOpenPreview={(f) => { setPreviewFolder(f); setIsPreviewFolderModalOpen(true); }}
                  onOpenEdit={(f) => { setEditingFolder(f); setIsEditFolderModalOpen(true); }}
                  onOpenDelete={setDeletePromoTarget}
                  onOpenInfo={(f) => { setInfoModalFolder(f); setIsFolderInfoModalOpen(true); }}
                  onOpenJoin={handleOpenJoinFolderModal}
                  onNavigateChannels={() => onNavigate('/channels')}
                  onOpenLeave={handleOpenLeaveModal}
                  onOpenCustomTime={(f, p) => {
                    setSelectedTargetItem(f);
                    setSelectedParticipantTarget(p);
                    setCustomTimeInput(p.custom_publish_time ? toMskInputString(p.custom_publish_time) : '');
                    setCustomRepeatTimeInput(p.custom_repeat_publish_time ? toMskInputString(p.custom_repeat_publish_time) : '');
                    setIsCustomTimeModalOpen(true);
                  }}
                  onOpenContactAuthor={(f) => { setSelectedTargetItem(f); setIsContactAuthorModalOpen(true); }}
                  onCopyInvite={(f) => copyToClipboard(getInviteUrl('folder', f), 'Инвайт-ссылка скопирована')}
                  onOpenSponsorModal={(f, p) => {
                    setSponsorTargetFolder(f);
                    setSponsorTargetParticipant(p);
                    setIsSponsorActive(p.is_sponsor === 1);
                    setSponsorSkipPosting(Boolean(p.sponsor_skip_posting));
                    setIsSponsorModalOpen(true);
                  }}
                  onOpenRejectModal={(f, p) => { setSelectedTargetItem(f); setSelectedParticipantTarget(p); setRejectReason(''); setIsRejectModalOpen(true); }}
                  onApproveParticipant={handleApproveParticipant}
                  onOrganizerRemoveParticipant={handleOpenLeaveModal}
                  onSaveFolderLink={handleSaveFolderLink}
                  onCloseRecruitment={handleCloseRecruitment}
                  onReopenRecruitment={handleReopenRecruitment}
                  onPostponeWeek={handlePostponeWeek}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'selections' && (
        <div className="space-y-4">
          {filteredSelections.length === 0 ? (
            <div className="p-8 text-center rounded-3xl bg-gradient-to-r from-sky-50/60 via-pink-50/60 via-orange-50/60 via-pink-50/60 to-sky-50/60 backdrop-blur-md border border-pink-200/80">
              <Layers className="w-12 h-12 mx-auto text-pink-400 mb-3" />
              <h3 className="text-base font-bold text-slate-800">Подборки не найдены</h3>
              <p className="text-[14px] text-slate-600 mt-1 max-w-md mx-auto">Создайте первую тематическую подборку в Rich-формате или выберите другую категорию</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 w-full">
              {filteredSelections.map((selection) => (
                <SelectionCard
                  key={selection.id}
                  selection={selection}
                  isAuthor={isItemOrganizer(selection)}
                  isChannelsExpanded={Boolean(expandedSelectionChannels[selection.id])}
                  isUserChannel={isUserChannel}
                  toMskInputString={toMskInputString}
                  getInviteUrl={getInviteUrl}
                  getTmaInviteUrl={getTmaInviteUrl}
                  onCopyToClipboard={copyToClipboard}
                  onToggleChannels={(id) => setExpandedSelectionChannels((p) => ({ ...p, [id]: !p[id] }))}
                  onOpenEditSelection={(s) => { setEditingSelection(s); setIsEditSelectionModalOpen(true); }}
                  onOpenDeleteSelection={setDeletePromoTarget}
                  onOpenPreviewSelection={(sel) => { setPreviewSelection(sel); setIsPreviewSelectionModalOpen(true); }}
                  onOpenJoinSelection={handleOpenJoinSelectionModal}
                  onOpenLeaveSelection={handleOpenLeaveSelectionModal}
                  onOpenChannelDetail={(sel, ch) => setChannelDetailModal({ selection: sel, channel: ch })}
                  onOpenCustomTime={(sel, ch) => {
                    setSelectedTargetItem(sel);
                    setSelectedParticipantTarget(ch);
                    setCustomTimeInput(ch.custom_publish_time ? toMskInputString(ch.custom_publish_time) : '');
                    setCustomRepeatTimeInput('');
                    setIsCustomTimeModalOpen(true);
                  }}
                  onOpenEditChannel={handleOpenEditChannel}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'archive' && (
        <FoldersArchiveView
          folders={folders}
          selections={selections}
          currentUserId={String(currentUser?.id || '')}
          onOpenReanimate={(target) => setReanimateModalTarget(target)}
          onDeleteItem={(target) => setDeletePromoTarget(target)}
          onPreviewFolder={(folder) => { setPreviewFolder(folder); setIsPreviewFolderModalOpen(true); }}
          onPreviewSelection={(selection) => { setPreviewSelection(selection); setIsPreviewSelectionModalOpen(true); }}
        />
      )}

      <PromoPageModalsStack
        currentUser={currentUser}
        channels={channels}
        pf={pf}
        fallbackImageCost={pricing.imageModels.func_621}
        joinSelectionTotalCost={joinSelectionTotalCost}
        onRefreshUser={onRefreshUser}
        onNavigate={onNavigate}
        triggerRefresh={triggerRefresh}
        showStatus={showStatus}
        setToastSuccess={setToastSuccess}
        isUserChannel={isUserChannel}
        isItemOrganizer={isItemOrganizer}
        getInviteUrl={getInviteUrl}
        getTmaInviteUrl={getTmaInviteUrl}
        copyToClipboard={copyToClipboard}
        getCustomTimeValidationError={getCustomTimeValidationError}
        isCreateFolderModalOpen={isCreateFolderModalOpen}
        setIsCreateFolderModalOpen={setIsCreateFolderModalOpen}
        isEditFolderModalOpen={isEditFolderModalOpen}
        setIsEditFolderModalOpen={setIsEditFolderModalOpen}
        editingFolder={editingFolder}
        setEditingFolder={setEditingFolder}
        isCreateSelectionModalOpen={isCreateSelectionModalOpen}
        setIsCreateSelectionModalOpen={setIsCreateSelectionModalOpen}
        isEditSelectionModalOpen={isEditSelectionModalOpen}
        setIsEditSelectionModalOpen={setIsEditSelectionModalOpen}
        editingSelection={editingSelection}
        setEditingSelection={setEditingSelection}
        isPreviewFolderModalOpen={isPreviewFolderModalOpen}
        setIsPreviewFolderModalOpen={setIsPreviewFolderModalOpen}
        previewFolder={previewFolder}
        setPreviewFolder={setPreviewFolder}
        isPreviewSelectionModalOpen={isPreviewSelectionModalOpen}
        setIsPreviewSelectionModalOpen={setIsPreviewSelectionModalOpen}
        previewSelection={previewSelection}
        setPreviewSelection={setPreviewSelection}
        isJoinFolderModalOpen={isJoinFolderModalOpen}
        setIsJoinFolderModalOpen={setIsJoinFolderModalOpen}
        selectedTargetItem={selectedTargetItem}
        selectedChannelIdsForFolder={selectedChannelIdsForFolder}
        setSelectedChannelIdsForFolder={setSelectedChannelIdsForFolder}
        isChannelDropdownOpen={isChannelDropdownOpen}
        setIsChannelDropdownOpen={setIsChannelDropdownOpen}
        channelSearchQuery={channelSearchQuery}
        setChannelSearchQuery={setChannelSearchQuery}
        isSubmittingJoinFolder={isSubmittingJoinFolder}
        handleToggleChannelSelection={(id) => setSelectedChannelIdsForFolder((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))}
        handleSelectAllEligibleChannels={(folder) => {
          const minSubs = Number(folder?.min_subscribers || 0);
          const eligibleIds = channels.filter((c) => (c.subscribers || c.subscribersCount || 0) >= minSubs).map((c) => String(c.id));
          setSelectedChannelIdsForFolder(eligibleIds.length > 0 ? eligibleIds : channels.map((c) => String(c.id)));
        }}
        handleJoinFolder={handleJoinFolder}
        isLeaveFolderModalOpen={isLeaveFolderModalOpen}
        setIsLeaveFolderModalOpen={setIsLeaveFolderModalOpen}
        leaveTargetFolder={leaveTargetFolder}
        setLeaveTargetFolder={setLeaveTargetFolder}
        leaveTargetParticipant={leaveTargetParticipant}
        setLeaveTargetParticipant={setLeaveTargetParticipant}
        isLeavingFolder={isLeavingFolder}
        handleConfirmLeave={handleConfirmLeave}
        isLeaveSelectionModalOpen={isLeaveSelectionModalOpen}
        setIsLeaveSelectionModalOpen={setIsLeaveSelectionModalOpen}
        leaveTargetSelection={leaveTargetSelection}
        setLeaveTargetSelection={setLeaveTargetSelection}
        leaveTargetSelectionChannel={leaveTargetSelectionChannel}
        setLeaveTargetSelectionChannel={setLeaveTargetSelectionChannel}
        isLeavingSelection={isLeavingSelection}
        handleConfirmLeaveSelection={handleConfirmLeaveSelection}
        isJoinSelectionModalOpen={isJoinSelectionModalOpen}
        setIsJoinSelectionModalOpen={setIsJoinSelectionModalOpen}
        selectedChannelIdForSelection={selectedChannelIdForSelection}
        setSelectedChannelIdForSelection={setSelectedChannelIdForSelection}
        selChannelAvatarUrl={selChannelAvatarUrl}
        setSelChannelAvatarUrl={setSelChannelAvatarUrl}
        selChannelPromoText={selChannelPromoText}
        setSelChannelPromoText={setSelChannelPromoText}
        isAiGeneratingChannelAvatar={isAiGeneratingChannelAvatar}
        isAiGeneratingChannelPromo={isAiGeneratingChannelPromo}
        isSubmittingJoinSelection={isSubmittingJoinSelection}
        handleGenerateChannelImageAi={handleGenerateChannelImageAi}
        handleGenerateChannelPromoAi={handleGenerateChannelPromoAi}
        handleJoinSelection={handleJoinSelection}
        isEditChannelModalOpen={isEditChannelModalOpen}
        setIsEditChannelModalOpen={setIsEditChannelModalOpen}
        editingChannelTarget={editingChannelTarget}
        editingChannelAvatar={editingChannelAvatar}
        setEditingChannelAvatar={setEditingChannelAvatar}
        editingChannelText={editingChannelText}
        setEditingChannelText={setEditingChannelText}
        isSavingChannelEdit={isSavingChannelEdit}
        handleSaveEditChannel={handleSaveEditChannel}
        isCustomTimeModalOpen={isCustomTimeModalOpen}
        setIsCustomTimeModalOpen={setIsCustomTimeModalOpen}
        selectedParticipantTarget={selectedParticipantTarget}
        customTimeInput={customTimeInput}
        setCustomTimeInput={setCustomTimeInput}
        customRepeatTimeInput={customRepeatTimeInput}
        setCustomRepeatTimeInput={setCustomRepeatTimeInput}
        isSavingCustomTime={isSavingCustomTime}
        handleSaveCustomTime={handleSaveCustomTime}
        isSponsorModalOpen={isSponsorModalOpen}
        setIsSponsorModalOpen={setIsSponsorModalOpen}
        sponsorTargetFolder={sponsorTargetFolder}
        sponsorTargetParticipant={sponsorTargetParticipant}
        isSponsorActive={isSponsorActive}
        setIsSponsorActive={setIsSponsorActive}
        sponsorSkipPosting={sponsorSkipPosting}
        setSponsorSkipPosting={setSponsorSkipPosting}
        isSavingSponsor={isSavingSponsor}
        handleSaveSponsor={handleSaveSponsor}
        isContactAuthorModalOpen={isContactAuthorModalOpen}
        setIsContactAuthorModalOpen={setIsContactAuthorModalOpen}
        isRejectModalOpen={isRejectModalOpen}
        setIsRejectModalOpen={setIsRejectModalOpen}
        rejectReason={rejectReason}
        setRejectReason={setRejectReason}
        handleConfirmReject={handleConfirmReject}
        isSelectionResultsModalOpen={isSelectionResultsModalOpen}
        setIsSelectionResultsModalOpen={setIsSelectionResultsModalOpen}
        isLoadingResults={isLoadingResults}
        resultsData={resultsData}
        handleFinalizeResults={handleFinalizeResults}
        channelDetailModal={channelDetailModal}
        setChannelDetailModal={setChannelDetailModal}
        handleOpenEditChannel={handleOpenEditChannel}
        isFolderInfoModalOpen={isFolderInfoModalOpen}
        setIsFolderInfoModalOpen={setIsFolderInfoModalOpen}
        infoModalFolder={infoModalFolder}
        cutoffWarning={cutoffWarning}
        setCutoffWarning={setCutoffWarning}
        handlePostponeWeek={handlePostponeWeek}
        reanimateModalTarget={reanimateModalTarget}
        setReanimateModalTarget={setReanimateModalTarget}
        deletePromoTarget={deletePromoTarget}
        setDeletePromoTarget={setDeletePromoTarget}
        isDeletingPromo={isDeletingPromo}
        handleConfirmDeletePromo={handleConfirmDeletePromo}
      />
    </div>
  );
}
