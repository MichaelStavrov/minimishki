import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type Post } from '@prisma/client';
import { createHash } from 'node:crypto';

import { isPhoneEvent, LEAD_STATUS, POLICY_VERSION } from '@minimishki/shared';

import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import type { EventLeadDto } from './dto/event-lead.dto';
import { phoneKeyOf } from './lead-phone';
import { rejectLeadLimit } from './lead-limit';

type EventPost = Pick<
  Post,
  | 'id'
  | 'slug'
  | 'title'
  | 'eventStartsAt'
  | 'eventEndsAt'
  | 'registrationLabel'
  | 'registrationUrl'
>;

const registrationLimit = 3;
const registrationWindowMs = 60 * 60 * 1000;
const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow',
  dateStyle: 'long',
  timeStyle: 'short',
});

@Injectable()
export class EventLeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async create(dto: EventLeadDto, spam: boolean): Promise<{ id: string }> {
    const digits = phoneKeyOf(dto.phone);
    const phone = /^7\d{10}$/.test(digits) || dto.phone.startsWith('+') ? '+' + digits : digits;
    const phones = [digits, '+' + digits];
    if (/^79\d{9}$/.test(digits)) phones.push(digits.slice(1));
    const start = Date.parse(dto.eventStartsAt);
    if (!Number.isFinite(start)) throw new BadRequestException('Укажите время события');
    const count = dto.ticketCount ?? 1;
    // Один ключ попытки относится к одному набору данных. Угадать чужую заявку по телефону нельзя.
    function receiptId(number: string, time: string) {
      const digest = createHash('sha256')
        .update(JSON.stringify([dto.requestId, dto.postId, time, number, count]))
        .digest('hex');
      return `event_${digest}`;
    }
    const iso = new Date(start).toISOString();
    const id = receiptId(phone, iso);
    // Учитываем квитанции до нормализации времени и номера без плюса.
    const ids = phones.flatMap((number) => [
      receiptId(number, iso),
      receiptId(number, dto.eventStartsAt),
    ]);

    return this.prisma.$transaction(async (tx) => {
      // Все записи на одно событие проходят через одну блокировку до завершения транзакции.
      const [post] = await tx.$queryRaw<EventPost[]>(Prisma.sql`
        SELECT "id", "slug", "title", "eventStartsAt", "eventEndsAt", "registrationLabel", "registrationUrl"
        FROM "Post"
        WHERE "id" = ${dto.postId} AND "isPublished" = true AND "publishedAt" <= CURRENT_TIMESTAMP AT TIME ZONE 'UTC'
        FOR UPDATE
      `);
      if (!post) throw new NotFoundException('Событие недоступно');

      const saved = await tx.lead.findFirst({
        where: { id: { in: [...new Set(ids)] } },
        select: { id: true },
      });
      if (saved) return saved;
      if (!post.eventStartsAt || !isPhoneEvent(post, Date.now())) {
        throw new ConflictException(
          'Запись через форму для этого события закрыта. Обновите страницу.',
        );
      }
      if (post.eventStartsAt.getTime() !== start) {
        throw new ConflictException(
          'Время события изменилось. Обновите страницу и проверьте дату.',
        );
      }

      const marker = `\nID события: ${post.id}`;
      // Prisma использует LIKE. Экранируем его спецсимволы для буквального совпадения.
      // Серверный префикс id исключает обычные заявки с произвольным комментарием.
      const recent = await tx.lead.count({
        where: {
          id: { startsWith: 'event\\_' },
          phone: { in: phones },
          status: spam ? LEAD_STATUS.SPAM : { not: LEAD_STATUS.SPAM },
          comment: { endsWith: marker.replace(/[\\%_]/g, '\\$&') },
          createdAt: { gte: new Date(Date.now() - registrationWindowMs) },
        },
      });
      if (recent >= registrationLimit) {
        rejectLeadLimit('На этот номер уже оформлены три заявки на событие за последний час.');
      }

      const when =
        post.eventEndsAt && post.eventEndsAt > post.eventStartsAt
          ? dateFormat.formatRange(post.eventStartsAt, post.eventEndsAt)
          : dateFormat.format(post.eventStartsAt);
      const comment =
        [
          `Событие: ${post.title}`,
          `Когда: ${when} (МСК)`,
          `Запрошено билетов: ${count}`,
          `Публикация: /news/${post.slug}`,
        ].join('\n') + marker;
      const lead = await tx.lead.create({
        data: {
          id,
          name: `Запись на «${post.title}»`,
          phone,
          comment,
          status: spam ? LEAD_STATUS.SPAM : LEAD_STATUS.NEW,
          consentedAt: new Date(),
          consentVersion: POLICY_VERSION,
        },
        select: { id: true },
      });
      if (!spam) await this.notifications.enqueueLeadCreated(tx, lead.id);
      return lead;
    });
  }
}
