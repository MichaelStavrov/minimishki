import type { LeadDto } from '@minimishki/shared';

import { apiRequest } from '@/shared/api';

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

export function createLead(payload: CreateLeadPayload): Promise<LeadDto>;
export function createLead(payload: EventLeadPayload): Promise<{ id: string }>;
export async function createLead(payload: CreateLeadPayload | EventLeadPayload) {
  const lead = await apiRequest<LeadDto | { id: string }>('/leads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!lead || typeof lead.id !== 'string' || !lead.id.trim()) {
    throw new Error('API не подтвердил сохранение заявки');
  }
  return lead;
}
