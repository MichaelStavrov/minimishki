import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NotificationChannel, NotificationKind, NotificationStatus, Prisma } from '@prisma/client';
import nodemailer, { type Transporter } from 'nodemailer';

import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../prisma/prisma.service';
import {
  NOTIFICATION_BATCH_SIZE,
  NOTIFICATION_LOCK_TIMEOUT_MS,
  NOTIFICATION_MAX_ATTEMPTS,
  NOTIFICATION_POLL_INTERVAL_MS,
  NOTIFICATION_RETRY_DELAYS_MS,
} from './notifications.constants';

type ClaimedNotificationJob = {
  id: string;
  lockedAt: Date;
};

type NotificationJobWithLead = Prisma.NotificationJobGetPayload<{
  include: {
    lead: {
      include: {
        service: {
          select: {
            title: true;
          };
        };
      };
    };
  };
}>;

/**
 * Обрабатывает outbox внутри API-процесса. Блокировка строки через SKIP LOCKED
 * позволяет безопасно запустить несколько экземпляров API позже.
 */
@Injectable()
export class NotificationsProcessor implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsProcessor.name);
  private interval: NodeJS.Timeout | undefined;
  private isProcessing = false;
  private transporter: Transporter | undefined;
  private lastMaxMessageSentAt = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  onModuleInit(): void {
    void this.processDueJobs();
    this.interval = setInterval(() => void this.processDueJobs(), NOTIFICATION_POLL_INTERVAL_MS);
  }

  onModuleDestroy(): void {
    if (this.interval !== undefined) {
      clearInterval(this.interval);
    }
  }

  private async processDueJobs(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      const claimedJobs = await this.claimDueJobs();

      for (const claimedJob of claimedJobs) {
        await this.processJob(claimedJob);
      }
    } catch (error) {
      this.logger.error(`Не удалось получить задания уведомлений: ${getErrorMessage(error)}`);
    } finally {
      this.isProcessing = false;
    }
  }

  private async claimDueJobs(): Promise<ClaimedNotificationJob[]> {
    const lockTimeoutSeconds = Math.floor(NOTIFICATION_LOCK_TIMEOUT_MS / 1000);

    return this.prisma.$queryRaw<ClaimedNotificationJob[]>(Prisma.sql`
      WITH claimed AS (
        SELECT "id"
        FROM "NotificationJob"
        WHERE (
          "status" = ${NotificationStatus.PENDING}::"NotificationStatus"
          AND "nextAttemptAt" <= NOW()
        ) OR (
          "status" = ${NotificationStatus.PROCESSING}::"NotificationStatus"
          AND "lockedAt" < NOW() - (${lockTimeoutSeconds} * INTERVAL '1 second')
        )
        ORDER BY "nextAttemptAt" ASC, "id" ASC
        LIMIT ${NOTIFICATION_BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE "NotificationJob"
      SET
        "status" = ${NotificationStatus.PROCESSING}::"NotificationStatus",
        "lockedAt" = NOW(),
        "attempts" = "attempts" + 1,
        "updatedAt" = NOW()
      FROM claimed
      WHERE "NotificationJob"."id" = claimed."id"
      RETURNING "NotificationJob"."id", "NotificationJob"."lockedAt"
    `);
  }

  private async processJob(claimedJob: ClaimedNotificationJob): Promise<void> {
    const job = await this.prisma.notificationJob.findUnique({
      where: { id: claimedJob.id },
      include: {
        lead: {
          include: {
            service: {
              select: { title: true },
            },
          },
        },
      },
    });

    if (!job) {
      this.logger.warn(`Задание уведомления ${claimedJob.id} исчезло до обработки`);
      return;
    }

    try {
      await this.send(job);
      await this.markSent(claimedJob);
    } catch (error) {
      await this.markFailure(claimedJob, job.attempts, error);
    }
  }

  private async send(job: NotificationJobWithLead): Promise<void> {
    if (job.channel === NotificationChannel.MAX) {
      await this.sendMax(job);
      return;
    }

    await this.sendEmail(job);
  }

  private async sendMax(job: NotificationJobWithLead): Promise<void> {
    if (job.kind !== NotificationKind.LEAD_CREATED_STAFF) {
      throw new Error('MAX-автоответ родителю не поддерживается');
    }

    const token = this.config.get('notifications.maxBotToken', { infer: true });
    const chatId = this.config.get('notifications.maxChatId', { infer: true });

    if (!token || !chatId) {
      throw new Error(
        'MAX-уведомления не настроены: добавьте бота в рабочий чат и задайте MAX_CHAT_ID',
      );
    }

    await this.waitForMaxRateLimit();

    const url = new URL('https://platform-api2.max.ru/messages');
    url.searchParams.set('chat_id', chatId);

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text: createMaxStaffMessage(job),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    this.lastMaxMessageSentAt = Date.now();

    if (!response.ok) {
      throw new Error(`MAX API вернул HTTP ${response.status}`);
    }
  }

  private async waitForMaxRateLimit(): Promise<void> {
    const delay = 500 - (Date.now() - this.lastMaxMessageSentAt);
    if (delay > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
    }
  }

  private async sendEmail(job: NotificationJobWithLead): Promise<void> {
    const from = this.config.get('notifications.smtpFrom', { infer: true });
    if (!from) {
      throw new Error('SMTP-уведомления не настроены');
    }

    const recipient =
      job.kind === NotificationKind.LEAD_CREATED_STAFF
        ? this.config.get('notifications.staffEmail', { infer: true })
        : job.recipient;

    if (!recipient) {
      throw new Error('Не указан получатель email-уведомления');
    }

    const transporter = this.getTransporter();
    const isStaffNotification = job.kind === NotificationKind.LEAD_CREATED_STAFF;

    await transporter.sendMail({
      from,
      to: recipient,
      subject: isStaffNotification ? 'Новая заявка с сайта «Минимишки»' : 'Заявка принята',
      text: isStaffNotification ? createStaffMessage(job) : createParentMessage(job.lead.name),
    });
  }

  private getTransporter(): Transporter {
    if (this.transporter) return this.transporter;

    const host = this.config.get('notifications.smtpHost', { infer: true });
    const port = this.config.get('notifications.smtpPort', { infer: true });
    const user = this.config.get('notifications.smtpUser', { infer: true });
    const password = this.config.get('notifications.smtpPassword', { infer: true });

    if (!host || !port || !user || !password) {
      throw new Error('SMTP-уведомления не настроены');
    }

    this.transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass: password },
    });

    return this.transporter;
  }

  private async markSent(claimedJob: ClaimedNotificationJob): Promise<void> {
    const result = await this.prisma.notificationJob.updateMany({
      where: {
        id: claimedJob.id,
        status: NotificationStatus.PROCESSING,
        lockedAt: claimedJob.lockedAt,
      },
      data: {
        status: NotificationStatus.SENT,
        sentAt: new Date(),
        lockedAt: null,
        lastError: null,
      },
    });

    if (result.count === 0) {
      this.logger.warn(
        `Результат отправки задания ${claimedJob.id} не сохранён: блокировка устарела`,
      );
    }
  }

  private async markFailure(
    claimedJob: ClaimedNotificationJob,
    attempts: number,
    error: unknown,
  ): Promise<void> {
    const lastError = getErrorMessage(error).slice(0, 1000);
    const exhausted = attempts >= NOTIFICATION_MAX_ATTEMPTS;
    const retryDelay = NOTIFICATION_RETRY_DELAYS_MS[Math.min(attempts - 1, 3)];

    const result = await this.prisma.notificationJob.updateMany({
      where: {
        id: claimedJob.id,
        status: NotificationStatus.PROCESSING,
        lockedAt: claimedJob.lockedAt,
      },
      data: exhausted
        ? {
            status: NotificationStatus.FAILED,
            lockedAt: null,
            failedAt: new Date(),
            lastError,
          }
        : {
            status: NotificationStatus.PENDING,
            lockedAt: null,
            nextAttemptAt: new Date(Date.now() + retryDelay),
            lastError,
          },
    });

    if (result.count === 0) return;

    const state = exhausted ? 'окончательно не доставлено' : 'будет повторено';
    this.logger.error(`Уведомление ${claimedJob.id} ${state}: ${lastError}`);
  }
}

function createMaxStaffMessage(job: NotificationJobWithLead): string {
  const isEvent = job.leadId.startsWith('event_');
  if (!isEvent && job.id === job.leadId) {
    // MAX получает обычный текст. Пользовательское имя занимает ровно одну строку.
    const name = job.lead.name.replace(/[\s\p{Cc}\p{Bidi_Control}]+/gu, ' ').trim();
    return [
      'Новая заявка с сайта',
      `Имя: ${name || 'не указано'}`,
      `Телефон для связи: ${job.lead.phone.trim() || 'не указан'}`,
      `ID заявки: ${job.leadId}`,
    ].join('\n');
  }
  if (isEvent && job.id === job.leadId) {
    const title = job.lead.name
      .replace(/^Запись на «([\s\S]*)»$/u, '$1')
      .replace(/\s+/gu, ' ')
      .trim();
    return [
      `Мероприятие: ${title}`,
      `Телефон для связи: ${job.lead.phone}`,
      `ID заявки: ${job.leadId}`,
    ].join('\n');
  }
  return [
    isEvent ? 'Новая запись на событие' : 'Новая заявка с сайта',
    `ID заявки: ${job.leadId}`,
    'Подробности в разделе заявок админки.',
  ].join('\n');
}

function createStaffMessage(job: NotificationJobWithLead): string {
  const { lead } = job;
  const child = lead.childName
    ? `${lead.childName}${lead.childAge === null ? '' : `, ${lead.childAge} лет`}`
    : 'не указано';

  return [
    'Новая заявка с сайта «Минимишки»',
    `Имя: ${lead.name}`,
    `Телефон: ${lead.phone}`,
    `Email: ${lead.email ?? 'не указан'}`,
    `Ребёнок: ${child}`,
    `Направление: ${lead.service?.title ?? 'помогите выбрать'}`,
    `Комментарий: ${lead.comment ?? 'нет'}`,
  ].join('\n');
}

function createParentMessage(name: string): string {
  return [
    `Здравствуйте, ${name}!`,
    '',
    'Ваша заявка в детский центр «Минимишки» принята.',
    'Мы свяжемся с вами в течение дня и поможем выбрать подходящий формат.',
  ].join('\n');
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Неизвестная ошибка отправки';
}
