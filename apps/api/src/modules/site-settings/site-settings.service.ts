import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { SiteSettingsDto } from '@minimishki/shared';

import { serialize } from '../../common/serialize';
import { PrismaService } from '../../prisma/prisma.service';
import { UPLOADS_DIRECTORY } from '../uploads/uploads.constants';
import { UpdateSiteSettingsDto } from './dto/update-site-settings.dto';

const SITE_SETTINGS_ID = 1;

type SiteSettingsValues = Partial<
  Pick<
    Prisma.SiteSettingsUncheckedCreateInput,
    | 'administratorName'
    | 'homePhotoUrl'
    | 'administratorPhotoUrl'
    | 'hallPhotoUrl'
    | 'playroomPhotoUrl'
    | 'animationPhotoUrl'
    | 'bubblePhotoUrl'
    | 'paperPhotoUrl'
    | 'discoPhotoUrl'
    | 'tablePhotoUrl'
    | 'balloonsPhotoUrl'
    | 'phone'
    | 'email'
    | 'address'
    | 'workingHours'
    | 'vkUrl'
    | 'telegramUrl'
    | 'whatsappUrl'
    | 'legalName'
    | 'inn'
    | 'privacyPolicyUrl'
    | 'cookiePolicyUrl'
  >
>;

const SITE_SETTINGS_SELECT = {
  administratorName: true,
  homePhotoUrl: true,
  administratorPhotoUrl: true,
  hallPhotoUrl: true,
  playroomPhotoUrl: true,
  animationPhotoUrl: true,
  bubblePhotoUrl: true,
  paperPhotoUrl: true,
  discoPhotoUrl: true,
  tablePhotoUrl: true,
  balloonsPhotoUrl: true,
  phone: true,
  email: true,
  address: true,
  workingHours: true,
  vkUrl: true,
  telegramUrl: true,
  whatsappUrl: true,
  legalName: true,
  inn: true,
  privacyPolicyUrl: true,
  cookiePolicyUrl: true,
  updatedAt: true,
} satisfies Prisma.SiteSettingsSelect;

/** Настройки представлены одной строкой с известным ключом: это исключает дубликаты. */
@Injectable()
export class SiteSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async get(): Promise<SiteSettingsDto> {
    const settings = await this.prisma.siteSettings.upsert({
      where: { id: SITE_SETTINGS_ID },
      create: { id: SITE_SETTINGS_ID },
      update: {},
      select: SITE_SETTINGS_SELECT,
    });

    return serialize(settings);
  }

  async update(dto: UpdateSiteSettingsDto): Promise<SiteSettingsDto> {
    const data = normalize(dto);
    for (const [key, value] of Object.entries(data)) {
      if (!key.endsWith('PhotoUrl') || !value) continue;
      const path = join(UPLOADS_DIRECTORY, value.slice('/uploads/'.length));
      const info = await stat(path).catch(() => null);
      if (!info?.isFile() || !info.size)
        throw new BadRequestException('Файл фотографии не найден. Загрузите его ещё раз.');
    }
    const settings = await this.prisma.siteSettings.upsert({
      where: { id: SITE_SETTINGS_ID },
      create: { id: SITE_SETTINGS_ID, ...data },
      update: data,
      select: SITE_SETTINGS_SELECT,
    });

    return serialize(settings);
  }
}

/** Пустая строка из формы означает отсутствие значения, а не полезные данные. */
function normalize(dto: UpdateSiteSettingsDto): SiteSettingsValues {
  return {
    administratorName: normalizeValue(dto.administratorName),
    homePhotoUrl: normalizeValue(dto.homePhotoUrl),
    administratorPhotoUrl: normalizeValue(dto.administratorPhotoUrl),
    hallPhotoUrl: normalizeValue(dto.hallPhotoUrl),
    playroomPhotoUrl: normalizeValue(dto.playroomPhotoUrl),
    animationPhotoUrl: normalizeValue(dto.animationPhotoUrl),
    bubblePhotoUrl: normalizeValue(dto.bubblePhotoUrl),
    paperPhotoUrl: normalizeValue(dto.paperPhotoUrl),
    discoPhotoUrl: normalizeValue(dto.discoPhotoUrl),
    tablePhotoUrl: normalizeValue(dto.tablePhotoUrl),
    balloonsPhotoUrl: normalizeValue(dto.balloonsPhotoUrl),
    phone: normalizeValue(dto.phone),
    email: normalizeValue(dto.email),
    address: normalizeValue(dto.address),
    workingHours: normalizeValue(dto.workingHours),
    vkUrl: normalizeValue(dto.vkUrl),
    telegramUrl: normalizeValue(dto.telegramUrl),
    whatsappUrl: normalizeValue(dto.whatsappUrl),
    legalName: normalizeValue(dto.legalName),
    inn: normalizeValue(dto.inn),
    privacyPolicyUrl: normalizeValue(dto.privacyPolicyUrl),
    cookiePolicyUrl: normalizeValue(dto.cookiePolicyUrl),
  };
}

function normalizeValue(value: string | null | undefined): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  return value.trim() || null;
}
