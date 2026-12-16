import {
  BadRequestException,
  Injectable,
  ValidationPipe,
  type PipeTransform,
} from '@nestjs/common';
import { PickType } from '@nestjs/mapped-types';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

import { CreateLeadDto } from './create-lead.dto';

export class EventLeadDto extends PickType(CreateLeadDto, ['consent', 'website'] as const) {
  /** У квитанции и часового лимита должен быть один и тот же ключ телефона. */
  @Transform(({ value }: { value: unknown }) => {
    if (typeof value !== 'string') return value;
    if (value.length > 50) {
      throw new BadRequestException('Телефон не должен превышать 50 символов');
    }
    if (!/^ *\+?[\d ()-]+$/.test(value)) {
      throw new BadRequestException(
        'Допустимы цифры, пробелы, скобки, дефисы и один плюс в начале номера',
      );
    }
    return value.replace(/[ ()-]/g, '').replace(/^8(?=\d{10}$)/, '+7');
  })
  @IsString()
  @Matches(/^\+?\d{7,15}$/, { message: 'Укажите телефон длиной от 7 до 15 цифр' })
  phone: string;

  @IsString()
  @MaxLength(100)
  @Matches(/^\S+$/)
  postId: string;

  /** Защищает от отправки заявки на время, изменившееся после открытия страницы. */
  @IsDateString()
  @Matches(/T.+(?:Z|[+-]\d{2}:\d{2})$/i)
  eventStartsAt: string;

  @IsUUID('4')
  requestId: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  ticketCount?: number;
}

/** Для объединения типов Nest не может самостоятельно определить класс DTO. */
@Injectable()
export class PublicLeadPipe implements PipeTransform<
  unknown,
  Promise<CreateLeadDto | EventLeadDto>
> {
  private readonly ordinary = new ValidationPipe({
    expectedType: CreateLeadDto,
    transform: true,
    whitelist: true,
  });
  private readonly event = new ValidationPipe({
    expectedType: EventLeadDto,
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  });

  transform(value: unknown): Promise<CreateLeadDto | EventLeadDto> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new BadRequestException('Ожидается объект заявки');
    }
    const eventRequest = ['postId', 'requestId', 'eventStartsAt', 'ticketCount'].some((key) =>
      Object.hasOwn(value, key),
    );
    return (eventRequest ? this.event : this.ordinary).transform(value, { type: 'body' });
  }
}
