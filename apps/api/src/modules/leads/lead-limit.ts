import { HttpException, HttpStatus } from '@nestjs/common';

/** Формат ApiErrorDto позволяет обеим формам показать причину отказа. */
export function rejectLeadLimit(
  message = 'Слишком много попыток. Пожалуйста, попробуйте позже.',
): never {
  const statusCode = HttpStatus.TOO_MANY_REQUESTS;
  throw new HttpException({ statusCode, error: 'Too Many Requests', message }, statusCode);
}
