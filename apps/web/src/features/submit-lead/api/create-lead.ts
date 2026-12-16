import { apiRequest, ApiError } from '@/shared/api';

export type CreateLeadPayload = {
  name: string;
  phone: string;
  email: string;
  childName: string | null;
  childAge: number | null;
  comment: string | null;
  serviceId: string | null;
  consent: true;
};

type EventLeadPayload = {
  postId: string;
  eventStartsAt: string;
  requestId: string;
  ticketCount: number;
  phone: string;
  consent: true;
};

export async function requestToken() {
  const result = await apiRequest<{ token: string }>('/leads/token', {
    method: 'POST',
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  if (!result?.token) throw new Error('Не удалось подготовить форму');
  return result.token;
}

export async function createLead(
  payload: CreateLeadPayload | EventLeadPayload,
  protection: { website: string; token: Promise<string | undefined> | null },
) {
  const send = (token: string) =>
    apiRequest<{ id: string }>('/leads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lead-Token': token },
      body: JSON.stringify({ ...payload, website: protection.website }),
    });
  const token = (await protection.token) ?? (await requestToken());
  const lead = await send(token).catch(async (error: unknown) => {
    // После долгой паузы или смены сети обновляем токен без потери полей.
    if (error instanceof ApiError && error.statusCode === 403) return send(await requestToken());
    throw error;
  });
  if (!lead || typeof lead.id !== 'string' || !lead.id.trim()) {
    throw new Error('API не подтвердил сохранение заявки');
  }
  return lead;
}
