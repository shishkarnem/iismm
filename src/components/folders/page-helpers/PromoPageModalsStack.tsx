import React from 'react';
import { UserAccount } from '../../../types';
import { FolderEditorModal } from '../../FolderEditorModal';
import { SelectionEditorModal } from '../../SelectionEditorModal';
import { LeaveSelectionModal } from '../../selections/LeaveSelectionModal';
import ReanimateModal, { ReanimateTarget } from '../ReanimateModal';
import DeletePromoModal, { DeletePromoTarget } from '../DeletePromoModal';
import { PromoPostPreviewModal } from '../PromoPostPreviewModal';
import { JoinFolderModal } from '../page/JoinFolderModal';
import { JoinSelectionModal } from '../page/JoinSelectionModal';
import { EditSelectionChannelModal } from '../page/EditSelectionChannelModal';
import { LeaveFolderModal, CustomTimeModal, SponsorModal } from '../page/FolderCustomTimeSponsorModals';
import { PromoSecondaryModals, RecruitmentCutoffWarningTarget } from '../page/PromoSecondaryModals';

interface PromoPageModalsStackProps {
  currentUser: UserAccount;
  channels: any[];
  pf: any;
  fallbackImageCost: number;
  joinSelectionTotalCost: number;
  onRefreshUser?: () => void;
  onNavigate: (path: string) => void;
  triggerRefresh: () => void;
  showStatus: (text: string, type?: 'success' | 'error') => void;
  setToastSuccess: (v: string | null) => void;
  isUserChannel: (p: any) => boolean;
  isItemOrganizer: (item: any) => boolean;
  getInviteUrl: (type: 'folder' | 'selection', item: any) => string;
  getTmaInviteUrl: (type: 'folder' | 'selection', item: any) => string;
  copyToClipboard: (text: string, msg?: string) => void;
  getCustomTimeValidationError: (input: string, baseIso: string | undefined | null, label: string) => string | null;

  isCreateFolderModalOpen: boolean;
  setIsCreateFolderModalOpen: (v: boolean) => void;
  isEditFolderModalOpen: boolean;
  setIsEditFolderModalOpen: (v: boolean) => void;
  editingFolder: any | null;
  setEditingFolder: (v: any | null) => void;

  isCreateSelectionModalOpen: boolean;
  setIsCreateSelectionModalOpen: (v: boolean) => void;
  isEditSelectionModalOpen: boolean;
  setIsEditSelectionModalOpen: (v: boolean) => void;
  editingSelection: any | null;
  setEditingSelection: (v: any | null) => void;

  isPreviewFolderModalOpen: boolean;
  setIsPreviewFolderModalOpen: (v: boolean) => void;
  previewFolder: any | null;
  setPreviewFolder: (v: any | null) => void;
  isPreviewSelectionModalOpen: boolean;
  setIsPreviewSelectionModalOpen: (v: boolean) => void;
  previewSelection: any | null;
  setPreviewSelection: (v: any | null) => void;

  isJoinFolderModalOpen: boolean;
  setIsJoinFolderModalOpen: (v: boolean) => void;
  selectedTargetItem: any | null;
  selectedChannelIdsForFolder: string[];
  setSelectedChannelIdsForFolder: (v: string[]) => void;
  isChannelDropdownOpen: boolean;
  setIsChannelDropdownOpen: (v: boolean) => void;
  channelSearchQuery: string;
  setChannelSearchQuery: (v: string) => void;
  isSubmittingJoinFolder: boolean;
  handleToggleChannelSelection: (id: string) => void;
  handleSelectAllEligibleChannels: (folder: any) => void;
  handleJoinFolder: () => void;

  isLeaveFolderModalOpen: boolean;
  setIsLeaveFolderModalOpen: (v: boolean) => void;
  leaveTargetFolder: any | null;
  setLeaveTargetFolder: (v: any | null) => void;
  leaveTargetParticipant: any | null;
  setLeaveTargetParticipant: (v: any | null) => void;
  isLeavingFolder: boolean;
  handleConfirmLeave: () => void;

  isLeaveSelectionModalOpen: boolean;
  setIsLeaveSelectionModalOpen: (v: boolean) => void;
  leaveTargetSelection: any | null;
  setLeaveTargetSelection: (v: any | null) => void;
  leaveTargetSelectionChannel: any | null;
  setLeaveTargetSelectionChannel: (v: any | null) => void;
  isLeavingSelection: boolean;
  handleConfirmLeaveSelection: () => void;

  isJoinSelectionModalOpen: boolean;
  setIsJoinSelectionModalOpen: (v: boolean) => void;
  selectedChannelIdForSelection: string;
  setSelectedChannelIdForSelection: (v: string) => void;
  selChannelAvatarUrl: string;
  setSelChannelAvatarUrl: (v: string) => void;
  selChannelPromoText: string;
  setSelChannelPromoText: (v: string) => void;
  isAiGeneratingChannelAvatar: boolean;
  isAiGeneratingChannelPromo: boolean;
  isSubmittingJoinSelection: boolean;
  handleGenerateChannelImageAi: () => void;
  handleGenerateChannelPromoAi: () => void;
  handleJoinSelection: () => void;

  isEditChannelModalOpen: boolean;
  setIsEditChannelModalOpen: (v: boolean) => void;
  editingChannelTarget: any | null;
  editingChannelAvatar: string;
  setEditingChannelAvatar: (v: string) => void;
  editingChannelText: string;
  setEditingChannelText: (v: string) => void;
  isSavingChannelEdit: boolean;
  handleSaveEditChannel: () => void;

  isCustomTimeModalOpen: boolean;
  setIsCustomTimeModalOpen: (v: boolean) => void;
  selectedParticipantTarget: any | null;
  customTimeInput: string;
  setCustomTimeInput: (v: string) => void;
  customRepeatTimeInput: string;
  setCustomRepeatTimeInput: (v: string) => void;
  isSavingCustomTime: boolean;
  handleSaveCustomTime: () => void;

  isSponsorModalOpen: boolean;
  setIsSponsorModalOpen: (v: boolean) => void;
  sponsorTargetFolder: any | null;
  sponsorTargetParticipant: any | null;
  isSponsorActive: boolean;
  setIsSponsorActive: (v: boolean) => void;
  sponsorSkipPosting: boolean;
  setSponsorSkipPosting: (v: boolean) => void;
  isSavingSponsor: boolean;
  handleSaveSponsor: (isSponsor: boolean, skipPosting: boolean) => void;

  isContactAuthorModalOpen: boolean;
  setIsContactAuthorModalOpen: (v: boolean) => void;
  isRejectModalOpen: boolean;
  setIsRejectModalOpen: (v: boolean) => void;
  rejectReason: string;
  setRejectReason: (v: string) => void;
  handleConfirmReject: () => void;
  isSelectionResultsModalOpen: boolean;
  setIsSelectionResultsModalOpen: (v: boolean) => void;
  isLoadingResults: boolean;
  resultsData: any | null;
  handleFinalizeResults: (selId: string) => void;
  channelDetailModal: { channel: any; selection: any } | null;
  setChannelDetailModal: (v: { channel: any; selection: any } | null) => void;
  handleOpenEditChannel: (ch: any, sel: any) => void;
  isFolderInfoModalOpen: boolean;
  setIsFolderInfoModalOpen: (v: boolean) => void;
  infoModalFolder: any | null;
  cutoffWarning: RecruitmentCutoffWarningTarget | null;
  setCutoffWarning: (v: RecruitmentCutoffWarningTarget | null) => void;
  handlePostponeWeek: (folder: any) => void;

  reanimateModalTarget: ReanimateTarget | null;
  setReanimateModalTarget: (v: ReanimateTarget | null) => void;
  deletePromoTarget: DeletePromoTarget | null;
  setDeletePromoTarget: (v: DeletePromoTarget | null) => void;
  isDeletingPromo: boolean;
  handleConfirmDeletePromo: () => void;
}

export const PromoPageModalsStack: React.FC<PromoPageModalsStackProps> = (p) => {
  const uid = String(p.currentUser?.id || p.currentUser?.telegramId || '16926299042');

  return (
    <>
      {p.isCreateFolderModalOpen && (
        <FolderEditorModal
          isOpen={p.isCreateFolderModalOpen}
          onClose={() => p.setIsCreateFolderModalOpen(false)}
          currentUser={p.currentUser}
          onSaved={() => {
            p.showStatus('Папка успешно создана и открыта для набора каналов!');
            p.triggerRefresh();
            p.onRefreshUser?.();
          }}
          onBalanceUpdated={() => p.onRefreshUser?.()}
        />
      )}

      {p.isEditFolderModalOpen && p.editingFolder && (
        <FolderEditorModal
          isOpen={p.isEditFolderModalOpen}
          onClose={() => {
            p.setIsEditFolderModalOpen(false);
            p.setEditingFolder(null);
          }}
          folder={p.editingFolder}
          currentUser={p.currentUser}
          onSaved={() => {
            p.showStatus('Параметры папки успешно обновлены');
            p.triggerRefresh();
            p.onRefreshUser?.();
          }}
          onBalanceUpdated={() => p.onRefreshUser?.()}
          onRequestDeleteFolder={(f) =>
            p.setDeletePromoTarget({
              id: f.id,
              type: 'folder',
              title: f.title,
              participantsCount: f.participantsCount || 0
            })
          }
        />
      )}

      {p.isCreateSelectionModalOpen && (
        <SelectionEditorModal
          isOpen={p.isCreateSelectionModalOpen}
          onClose={() => p.setIsCreateSelectionModalOpen(false)}
          currentUser={p.currentUser}
          onSaved={() => {
            p.showStatus('Подборка успешно создана и открыта для набора каналов!');
            p.triggerRefresh();
          }}
          onBalanceUpdated={(newBal) => {
            if (p.currentUser) p.currentUser.pointsBalance = newBal;
            p.onRefreshUser?.();
          }}
        />
      )}

      {p.isEditSelectionModalOpen && p.editingSelection && (
        <SelectionEditorModal
          isOpen={p.isEditSelectionModalOpen}
          onClose={() => {
            p.setIsEditSelectionModalOpen(false);
            p.setEditingSelection(null);
          }}
          selection={p.editingSelection}
          currentUser={p.currentUser}
          onSaved={() => {
            p.showStatus('Подборка успешно обновлена!');
            p.triggerRefresh();
          }}
          onBalanceUpdated={(newBal) => {
            if (p.currentUser) p.currentUser.pointsBalance = newBal;
            p.onRefreshUser?.();
          }}
        />
      )}

      <PromoPostPreviewModal
        isOpen={p.isPreviewFolderModalOpen}
        mode="folder"
        item={p.previewFolder}
        onClose={() => {
          p.setIsPreviewFolderModalOpen(false);
          p.setPreviewFolder(null);
        }}
      />

      <PromoPostPreviewModal
        isOpen={p.isPreviewSelectionModalOpen}
        mode="selection"
        item={p.previewSelection}
        onClose={() => {
          p.setIsPreviewSelectionModalOpen(false);
          p.setPreviewSelection(null);
        }}
      />

      <JoinFolderModal
        isOpen={p.isJoinFolderModalOpen}
        folder={p.selectedTargetItem}
        channels={p.channels}
        selectedChannelIds={p.selectedChannelIdsForFolder}
        isDropdownOpen={p.isChannelDropdownOpen}
        setIsDropdownOpen={p.setIsChannelDropdownOpen}
        channelSearchQuery={p.channelSearchQuery}
        setChannelSearchQuery={p.setChannelSearchQuery}
        isSubmitting={p.isSubmittingJoinFolder}
        onClose={() => {
          p.setIsJoinFolderModalOpen(false);
          p.setIsChannelDropdownOpen(false);
        }}
        onNavigateChannels={() => {
          p.setIsJoinFolderModalOpen(false);
          p.onNavigate('/channels');
        }}
        onToggleChannel={p.handleToggleChannelSelection}
        onSelectAllEligible={p.handleSelectAllEligibleChannels}
        onClearSelection={() => p.setSelectedChannelIdsForFolder([])}
        onSubmit={p.handleJoinFolder}
      />

      <LeaveFolderModal
        isOpen={p.isLeaveFolderModalOpen}
        folder={p.leaveTargetFolder}
        participant={p.leaveTargetParticipant}
        isLeaving={p.isLeavingFolder}
        onClose={() => {
          p.setIsLeaveFolderModalOpen(false);
          p.setLeaveTargetFolder(null);
          p.setLeaveTargetParticipant(null);
        }}
        onConfirm={p.handleConfirmLeave}
      />

      <LeaveSelectionModal
        isOpen={p.isLeaveSelectionModalOpen}
        onClose={() => {
          p.setIsLeaveSelectionModalOpen(false);
          p.setLeaveTargetSelection(null);
          p.setLeaveTargetSelectionChannel(null);
        }}
        selection={p.leaveTargetSelection}
        isOrganizer={Boolean(p.leaveTargetSelection && p.isItemOrganizer(p.leaveTargetSelection))}
        userChannels={(() => {
          if (!p.leaveTargetSelection) return [];
          const activeChans = (p.leaveTargetSelection.channels || []).filter((c: any) => c.status === 'active');
          return p.isItemOrganizer(p.leaveTargetSelection)
            ? activeChans
            : activeChans.filter((c: any) => p.isUserChannel(c));
        })()}
        selectedChannel={p.leaveTargetSelectionChannel}
        onSelectChannel={p.setLeaveTargetSelectionChannel}
        onConfirmDelete={p.handleConfirmLeaveSelection}
        isDeleting={p.isLeavingSelection}
      />

      <JoinSelectionModal
        isOpen={p.isJoinSelectionModalOpen}
        selection={p.selectedTargetItem}
        channels={p.channels}
        currentUserId={uid}
        selectedChannelId={p.selectedChannelIdForSelection}
        setSelectedChannelId={p.setSelectedChannelIdForSelection}
        avatarUrl={p.selChannelAvatarUrl}
        setAvatarUrl={p.setSelChannelAvatarUrl}
        promoText={p.selChannelPromoText}
        setPromoText={p.setSelChannelPromoText}
        selectionJoinCost={p.pf.selectionJoin}
        selectionModerationCost={p.pf.selectionModeration}
        promoAiTextCost={p.pf.promoAiText}
        totalJoinCost={p.joinSelectionTotalCost}
        isGeneratingImage={p.isAiGeneratingChannelAvatar}
        isGeneratingPromo={p.isAiGeneratingChannelPromo}
        isSubmitting={p.isSubmittingJoinSelection}
        onClose={() => p.setIsJoinSelectionModalOpen(false)}
        onNavigateChannels={() => {
          p.setIsJoinSelectionModalOpen(false);
          p.onNavigate('/channels');
        }}
        onGenerateImageAi={p.handleGenerateChannelImageAi}
        onGeneratePromoAi={p.handleGenerateChannelPromoAi}
        onSubmit={p.handleJoinSelection}
      />

      <EditSelectionChannelModal
        isOpen={p.isEditChannelModalOpen}
        channelTarget={p.editingChannelTarget}
        selection={p.selectedTargetItem}
        currentUserId={uid}
        avatarUrl={p.editingChannelAvatar}
        setAvatarUrl={p.setEditingChannelAvatar}
        promoText={p.editingChannelText}
        setPromoText={p.setEditingChannelText}
        selectionEditCost={p.pf.selectionEdit}
        promoAiTextCost={p.pf.promoAiText}
        fallbackImageCost={p.fallbackImageCost}
        isSaving={p.isSavingChannelEdit}
        onClose={() => p.setIsEditChannelModalOpen(false)}
        onOpenPreviewWholeSelection={(sel) => {
          p.setIsEditChannelModalOpen(false);
          p.setPreviewSelection(sel);
          p.setIsPreviewSelectionModalOpen(true);
        }}
        onSave={p.handleSaveEditChannel}
        onStatus={p.showStatus}
        onRefreshUser={p.onRefreshUser}
      />

      <CustomTimeModal
        isOpen={p.isCustomTimeModalOpen}
        targetItem={p.selectedTargetItem}
        participantTarget={p.selectedParticipantTarget}
        customTimeInput={p.customTimeInput}
        setCustomTimeInput={p.setCustomTimeInput}
        customRepeatTimeInput={p.customRepeatTimeInput}
        setCustomRepeatTimeInput={p.setCustomRepeatTimeInput}
        getValidationError={p.getCustomTimeValidationError}
        isSaving={p.isSavingCustomTime}
        onClose={() => p.setIsCustomTimeModalOpen(false)}
        onSave={p.handleSaveCustomTime}
      />

      <SponsorModal
        isOpen={p.isSponsorModalOpen}
        folder={p.sponsorTargetFolder}
        participant={p.sponsorTargetParticipant}
        isSponsorActive={p.isSponsorActive}
        setIsSponsorActive={p.setIsSponsorActive}
        sponsorSkipPosting={p.sponsorSkipPosting}
        setSponsorSkipPosting={p.setSponsorSkipPosting}
        isSaving={p.isSavingSponsor}
        onClose={() => p.setIsSponsorModalOpen(false)}
        onSave={p.handleSaveSponsor}
      />

      <PromoSecondaryModals
        currentUser={p.currentUser}
        selectionEditCost={p.pf.selectionEdit}
        isContactAuthorModalOpen={p.isContactAuthorModalOpen}
        setIsContactAuthorModalOpen={p.setIsContactAuthorModalOpen}
        selectedTargetItem={p.selectedTargetItem}
        onNavigate={p.onNavigate}
        isRejectModalOpen={p.isRejectModalOpen}
        setIsRejectModalOpen={p.setIsRejectModalOpen}
        selectedParticipantTarget={p.selectedParticipantTarget}
        rejectReason={p.rejectReason}
        setRejectReason={p.setRejectReason}
        onConfirmReject={p.handleConfirmReject}
        isSelectionResultsModalOpen={p.isSelectionResultsModalOpen}
        setIsSelectionResultsModalOpen={p.setIsSelectionResultsModalOpen}
        isLoadingResults={p.isLoadingResults}
        resultsData={p.resultsData}
        onFinalizeResults={p.handleFinalizeResults}
        channelDetailModal={p.channelDetailModal}
        setChannelDetailModal={p.setChannelDetailModal}
        isUserChannel={p.isUserChannel}
        isItemOrganizer={p.isItemOrganizer}
        onOpenEditChannel={p.handleOpenEditChannel}
        onOpenPreviewSelection={(sel) => {
          p.setPreviewSelection(sel);
          p.setIsPreviewSelectionModalOpen(true);
        }}
        isFolderInfoModalOpen={p.isFolderInfoModalOpen}
        setIsFolderInfoModalOpen={p.setIsFolderInfoModalOpen}
        infoModalFolder={p.infoModalFolder}
        getInviteUrl={p.getInviteUrl}
        getTmaInviteUrl={p.getTmaInviteUrl}
        onCopyToClipboard={p.copyToClipboard}
        cutoffWarning={p.cutoffWarning}
        onCloseCutoffWarning={() => p.setCutoffWarning(null)}
        onPostponeFolderWeek={p.handlePostponeWeek}
        onRequestDeleteFolderFromWarning={(folder) =>
          p.setDeletePromoTarget({
            id: folder.id,
            type: 'folder',
            title: folder.title,
            participantsCount: folder.participantsCount || 0
          })
        }
      />

      <ReanimateModal
        isOpen={Boolean(p.reanimateModalTarget)}
        target={p.reanimateModalTarget}
        onClose={() => p.setReanimateModalTarget(null)}
        onSuccess={(msg) => {
          p.setToastSuccess(msg);
          p.triggerRefresh();
        }}
        userId={String(p.currentUser?.id || '')}
      />

      <DeletePromoModal
        isOpen={Boolean(p.deletePromoTarget)}
        target={p.deletePromoTarget}
        isDeleting={p.isDeletingPromo}
        onClose={() => p.setDeletePromoTarget(null)}
        onConfirm={p.handleConfirmDeletePromo}
      />
    </>
  );
};
