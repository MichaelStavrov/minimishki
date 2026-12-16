import { Module } from '@nestjs/common';

import { NotificationsModule } from '../notifications/notifications.module';
import { PublicLeadPipe } from './dto/event-lead.dto';
import { EventLeadsService } from './event-leads.service';
import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { LeadProtection, LeadGuard } from './lead-protection';

@Module({
  imports: [NotificationsModule],
  controllers: [LeadsController],
  providers: [LeadsService, EventLeadsService, PublicLeadPipe, LeadProtection, LeadGuard],
})
export class LeadsModule {}
