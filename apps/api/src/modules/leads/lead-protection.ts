import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  OnModuleDestroy,
} from '@nestjs/common';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';

import type { CreateLeadDto } from './dto/create-lead.dto';
import type { EventLeadDto } from './dto/event-lead.dto';
import { rejectLeadLimit } from './lead-limit';

const minute = 60_000;
const hour = 60 * minute;
const tokenLifetime = 30 * minute;
const maxClients = 10_000;

type Client = {
  attempts: number[];
  issued: number[];
  tokens: Map<string, number>;
};

export type LeadRequest = Request & { quickSubmission: boolean };

/** Один экземпляр API за Caddy. Память ограничена и очищается даже при отсутствии трафика. */
@Injectable()
export class LeadProtection implements OnModuleDestroy {
  private readonly clients = new Map<string, Client>();
  private readonly cleanup = setInterval(() => {
    for (const [ip, client] of this.clients) {
      this.expire(client, Date.now());
      if (!client.attempts.length && !client.tokens.size && !client.issued.length)
        this.clients.delete(ip);
    }
  }, minute).unref();

  onModuleDestroy() {
    clearInterval(this.cleanup);
  }

  private expire(client: Client, now: number) {
    client.attempts = client.attempts.filter((time) => now - time < hour);
    client.issued = client.issued.filter((time) => now - time < minute);
    for (const [token, time] of client.tokens) {
      if (now - time >= tokenLifetime) client.tokens.delete(token);
    }
  }

  private client(ip: string, now: number) {
    let client = this.clients.get(ip);
    if (!client) {
      if (this.clients.size >= maxClients) rejectLeadLimit();
      client = { attempts: [], issued: [], tokens: new Map() };
      this.clients.set(ip, client);
    }
    this.expire(client, now);
    return client;
  }

  issue(ip: string) {
    const now = Date.now();
    const client = this.client(ip, now);
    if (client.issued.length >= 20 || client.tokens.size >= 60) rejectLeadLimit();
    client.issued.push(now);
    const token = randomUUID();
    client.tokens.set(token, now);
    return { token };
  }

  consume(ip: string, token: unknown) {
    const now = Date.now();
    const client = this.client(ip, now);
    if (
      client.attempts.length >= 20 ||
      client.attempts.filter((time) => now - time < minute).length >= 5
    )
      rejectLeadLimit();
    client.attempts.push(now);
    const time = typeof token === 'string' ? client.tokens.get(token) : undefined;
    if (typeof token !== 'string' || time === undefined) {
      throw new ForbiddenException('Форма устарела. Обновите страницу и повторите отправку.');
    }
    client.tokens.delete(token);
    return now - time < 1500;
  }
}

@Injectable()
export class LeadGuard implements CanActivate {
  constructor(private readonly protection: LeadProtection) {}

  canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<LeadRequest>();
    request.quickSubmission = this.protection.consume(
      request.ip ?? '',
      request.get('X-Lead-Token'),
    );
    return true;
  }
}

export function isSpam(dto: CreateLeadDto | EventLeadDto, quick: boolean) {
  if (dto.website?.trim()) return true;
  if (!('name' in dto)) return false;
  const text = [dto.name, dto.childName, dto.comment].join(' ').normalize('NFKC');
  const links = text.match(/(?:https?:\/\/|www\.|t\.me\/|vk\.cc\/)\S+/gi)?.length ?? 0;
  const advertising =
    /продвижени[ея] сайт|раскрутк[аи]|купить базу|быстрый заработок|массовая рассылка|casino|казино/iu.test(
      text,
    );
  return links >= 2 || (links > 0 && (quick || advertising)) || (quick && advertising);
}
