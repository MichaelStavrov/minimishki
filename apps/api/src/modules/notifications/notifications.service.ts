import { Injectable } from '@nestjs/common';
import { NotificationChannel, NotificationKind, type Prisma } from '@prisma/client';

/** Создаёт задания в той же транзакции, что и новая заявка. */
@Injectable()
export class NotificationsService {
  async enqueueLeadCreated(
    transaction: Prisma.TransactionClient,
    leadId: string,
    parentEmail?: string,
  ): Promise<void> {
    const data: Prisma.NotificationJobCreateManyInput[] = [
      {
        // Отдельный ID различает новый формат и уже поставленные задания без телефона.
        id: leadId.startsWith('event_') ? leadId : undefined,
        leadId,
        channel: NotificationChannel.MAX,
        kind: NotificationKind.LEAD_CREATED_STAFF,
      },
    ];
    if (parentEmail !== undefined) {
      data.push(
        {
          leadId,
          channel: NotificationChannel.EMAIL,
          kind: NotificationKind.LEAD_CREATED_STAFF,
        },
        {
          leadId,
          channel: NotificationChannel.EMAIL,
          kind: NotificationKind.LEAD_CREATED_PARENT,
          recipient: parentEmail,
        },
      );
    }
    await transaction.notificationJob.createMany({ data });
  }
}
