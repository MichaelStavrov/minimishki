import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Ip,
  Req,
  UseGuards,
} from '@nestjs/common';

import { ROLE, type AdminLeadDto, type Paginated } from '@minimishki/shared';

import { Public } from '../../auth/decorators/public.decorator';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import type { JwtPayload } from '../../auth/auth.service';
import { CreateLeadDto } from './dto/create-lead.dto';
import { EventLeadDto, PublicLeadPipe } from './dto/event-lead.dto';
import { ListLeadsDto } from './dto/list-leads.dto';
import { UpdateLeadManagerCommentDto } from './dto/update-lead-manager-comment.dto';
import { UpdateLeadStatusDto } from './dto/update-lead-status.dto';
import { EventLeadsService } from './event-leads.service';
import { LeadProtection, LeadGuard, isSpam, type LeadRequest } from './lead-protection';
import { LeadsService } from './leads.service';

/** Маршруты /api/leads */
@Controller('leads')
export class LeadsController {
  constructor(
    private readonly leads: LeadsService,
    private readonly events: EventLeadsService,
    private readonly protection: LeadProtection,
  ) {}

  @Public()
  @Post('token')
  issue(@Ip() ip: string) {
    return this.protection.issue(ip);
  }

  @Public()
  @Post()
  @UseGuards(LeadGuard)
  async create(
    @Body(PublicLeadPipe) dto: CreateLeadDto | EventLeadDto,
    @Req() request: LeadRequest,
  ): Promise<{ id: string }> {
    const spam = isSpam(dto, request.quickSubmission);
    const { id } =
      dto instanceof EventLeadDto
        ? await this.events.create(dto, spam)
        : await this.leads.create(dto, spam);
    return { id };
  }

  /** Список заявок с пагинацией, поиском и административными фильтрами */
  @Roles(ROLE.ADMIN, ROLE.MANAGER)
  @Get()
  findAll(@Query() query: ListLeadsDto): Promise<Paginated<AdminLeadDto>> {
    return this.leads.findAll(query);
  }

  /** Неизменяемая история смены статуса видна только сотрудникам центра. */
  @Roles(ROLE.ADMIN, ROLE.MANAGER)
  @Get(':id/status-history')
  findStatusHistory(@Param('id') id: string) {
    return this.leads.findStatusHistory(id);
  }

  /** Карточка заявки вместе с актуальными данными выбранной услуги */
  @Roles(ROLE.ADMIN, ROLE.MANAGER)
  @Get(':id')
  findOne(@Param('id') id: string): Promise<AdminLeadDto> {
    return this.leads.findOne(id);
  }

  /** Смена статуса всегда записывает в аудит прежний статус, новый статус и сотрудника. */
  @Roles(ROLE.ADMIN, ROLE.MANAGER)
  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateLeadStatusDto,
    @CurrentUser() manager: JwtPayload,
  ): Promise<AdminLeadDto> {
    return this.leads.updateStatus(id, dto, manager);
  }

  /** Внутренняя заметка существует отдельно от истории смены статусов. */
  @Roles(ROLE.ADMIN, ROLE.MANAGER)
  @Patch(':id/manager-comment')
  updateManagerComment(
    @Param('id') id: string,
    @Body() dto: UpdateLeadManagerCommentDto,
  ): Promise<AdminLeadDto> {
    return this.leads.updateManagerComment(id, dto);
  }
}
