async function parseJsonSafe(res: Response): Promise<any> {
  const txt = await res.text();
  if (!txt) return {};
  try {
    return JSON.parse(txt);
  } catch {
    return { error: 'Сервер вернул некорректный ответ' };
  }
}

export async function apiFetchFolders(userId: string) {
  const res = await fetch(`/api/promo-folders?userId=${encodeURIComponent(userId)}`);
  return parseJsonSafe(res);
}

export async function apiFetchSelections(userId: string) {
  const res = await fetch(`/api/promo-selections?userId=${encodeURIComponent(userId)}`);
  return parseJsonSafe(res);
}

export async function apiFetchInvitations(userId: string) {
  const res = await fetch(`/api/promo-invitations?userId=${encodeURIComponent(userId)}`, {
    headers: { 'x-user-id': userId }
  });
  return res.ok ? parseJsonSafe(res) : { folders: [], selections: [] };
}

export async function apiRespondInvitation(
  action: 'confirm' | 'decline',
  type: 'folder' | 'selection',
  id: string,
  subId: string,
  userId: string
) {
  const endpoint =
    type === 'folder'
      ? `/api/promo-folders/${id}/${action}-invitation`
      : `/api/promo-selections/${id}/${action}-invitation`;
  const body = type === 'folder' ? { userId, participantId: subId } : { userId, chanId: subId };
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': userId },
    body: JSON.stringify(body)
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) throw new Error(data.error || 'Ошибка обработки приглашения');
  return data;
}

export async function apiDeletePromo(type: 'folder' | 'selection', id: string, userId?: string) {
  const endpoint = type === 'folder' ? `/api/promo-folders/${id}` : `/api/promo-selections/${id}`;
  const res = await fetch(endpoint, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
    body: JSON.stringify({ userId })
  });
  const data = await parseJsonSafe(res);
  return { ok: res.ok && data.success, data };
}

export async function apiSaveFolderLink(folderId: string, telegramFolderLink: string, userId?: string) {
  const res = await fetch(`/api/promo-folders/${folderId}/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
    body: JSON.stringify({ telegramFolderLink, userId })
  });
  const data = await parseJsonSafe(res);
  return { ok: res.ok && data.success, data };
}

export async function apiFolderLifecycle(
  folderId: string,
  action: 'close-recruitment' | 'reopen-recruitment' | 'postpone-week',
  userId?: string
) {
  const res = await fetch(`/api/promo-folders/${folderId}/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
    body: JSON.stringify({ userId })
  });
  const data = await res.json();
  return { ok: res.ok, data };
}

export async function apiSetFolderParticipantStatus(
  folderId: string,
  participantId: string,
  payload: Record<string, any>,
  userId?: string
) {
  const res = await fetch(`/api/promo-folders/${folderId}/participants/${participantId}/status`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
    body: JSON.stringify({ ...payload, userId })
  });
  const data = await res.json();
  return { ok: res.ok, data };
}

export async function apiSaveCustomTime(
  isSelection: boolean,
  itemId: string,
  targetId: string,
  payload: Record<string, any>
) {
  const endpoint = isSelection
    ? `/api/promo-selections/${itemId}/channel/${targetId}/custom-time`
    : `/api/promo-folders/${itemId}/participants/${targetId}/custom-time`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Ошибка установки персонального времени');
  return data;
}

export async function apiSaveSponsor(
  folderId: string,
  participantId: string,
  isSponsor: boolean,
  sponsorSkipPosting: boolean,
  userId?: string
) {
  const res = await fetch(`/api/promo-folders/${folderId}/participants/${participantId}/sponsor`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
    body: JSON.stringify({ isSponsor, sponsorSkipPosting, userId })
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Ошибка изменения статуса спонсора');
  return data;
}

export async function apiSaveSelectionChannelEdit(
  selectionId: string,
  chanId: string,
  payload: Record<string, any>
) {
  const res = await fetch(`/api/promo-selections/${selectionId}/channels/${chanId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function apiJoinFolder(folderId: string, payload: Record<string, any>) {
  const res = await fetch(`/api/promo-folders/${folderId}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function apiLeaveFolder(folderId: string, payload: Record<string, any>, userId?: string) {
  const res = await fetch(`/api/promo-folders/${folderId}/leave`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function apiJoinSelection(selectionId: string, payload: Record<string, any>) {
  const res = await fetch(`/api/promo-selections/${selectionId}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function apiLeaveSelection(selectionId: string, chanId: string, userId?: string) {
  const res = await fetch(`/api/promo-selections/${selectionId}/channels/${chanId}/leave`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
    body: JSON.stringify({ userId })
  });
  return res.json();
}

export async function apiRejectParticipantOrChannel(
  isFolder: boolean,
  itemId: string,
  targetId: string,
  rejectReason: string,
  userId?: string
) {
  const endpoint = isFolder
    ? `/api/promo-folders/${itemId}/participants/${targetId}/status`
    : `/api/promo-selections/${itemId}/channels/${targetId}/reject`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-user-id': String(userId || '') },
    body: JSON.stringify({ status: 'declined', rejectReason, userId })
  });
  return res.json();
}
