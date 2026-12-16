'use client';

import Link from 'next/link';
import { useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { ApiError } from '@/shared/api';
import { Button, Input } from '@/shared/ui';

import { createLead } from '../api/create-lead';

import { useLeadProtection } from './useLeadProtection';

type Props = {
  postId: string;
  title: string;
  startsAt: string;
  when: string;
  phoneHref: string;
  children?: ReactNode;
};

const confirmationTitle = 'Заявка отправлена';
const reservationNotice = 'Место ещё не забронировано.';
const callbackNotice = 'Администратор позвонит и подтвердит запись.';

export function EventLeadForm({ postId, title, startsAt, when, phoneHref, children }: Props) {
  const [open, setOpen] = useState(false);
  const protection = useLeadProtection();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const requestId = useRef<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (saved && dialog && !dialog.open) {
      // Браузер переводит фокус на единственную кнопку внутри модального окна.
      dialog.showModal();
    }
  }, [saved]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current || saved) return;
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    const phoneValue = values.get('phone');
    const phone = typeof phoneValue === 'string' ? phoneValue.trim() : '';
    const ticketCount = Number(values.get('tickets'));
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      requestId.current ??= crypto.randomUUID();
      await createLead(
        {
          postId,
          eventStartsAt: startsAt,
          requestId: requestId.current,
          phone,
          ticketCount,
          consent: true,
        },
        protection.take(),
      );
      setOpen(true);
      setSaved(true);
    } catch (cause) {
      lock.current = false;
      setError(
        cause instanceof ApiError
          ? cause.message
          : 'Не удалось получить подтверждение. Попробуйте отправить заявку ещё раз.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-w-0 space-y-3" id="event-registration">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <Button
          type="button"
          size="lg"
          aria-expanded={open}
          aria-controls="event-registration-panel"
          onClick={() => setOpen(!open)}
        >
          Записаться
        </Button>
        <a
          href={phoneHref}
          className="rounded-sm py-2 font-bold underline underline-offset-4 focus-visible:outline-2"
        >
          Позвонить
        </a>
        {children}
      </div>
      <div
        id="event-registration-panel"
        hidden={!open}
        className="max-w-lg min-w-0 rounded-2xl bg-cream-50 p-4 text-teal-700 sm:p-6"
      >
        {saved ? (
          <div
            ref={statusRef}
            role="status"
            tabIndex={-1}
            className="space-y-1 rounded-sm focus-visible:outline-2"
          >
            <p className="font-bold">{confirmationTitle}</p>
            <p className="text-sm">
              {reservationNotice} {callbackNotice}
            </p>
          </div>
        ) : (
          <form
            onFocusCapture={protection.prepare}
            aria-label="Заявка на событие"
            onSubmit={(event) => {
              void submit(event);
            }}
            aria-busy={busy}
          >
            {protection.field}
            <h2 className="text-xl font-black wrap-break-word">{title}</h2>
            <p className="mt-1">
              <time dateTime={startsAt}>{when}</time> (МСК)
            </p>
            <p className="my-3 text-sm">Администратор уточнит детали и наличие мест при звонке.</p>
            <fieldset disabled={busy} className="grid min-w-0 gap-4">
              <label className="grid min-w-0 gap-1 font-bold" htmlFor="event-phone">
                Телефон
                <Input
                  id="event-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  required
                  maxLength={50}
                  pattern={String.raw`(?=(?:\D*\d){7,15}\D*$)\+?[\d \(\)\-]+`}
                  title="Введите от 7 до 15 цифр. Можно использовать пробелы, скобки и дефисы."
                />
              </label>
              <label className="grid min-w-0 gap-1 font-bold" htmlFor="event-tickets">
                Количество билетов
                <Input
                  id="event-tickets"
                  name="tickets"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={Number.MAX_SAFE_INTEGER}
                  step={1}
                  defaultValue={1}
                  required
                />
              </label>
              <label className="flex items-start gap-3 text-sm leading-6">
                <input
                  type="checkbox"
                  name="consent"
                  required
                  className="mt-1 size-4 shrink-0 accent-teal-600"
                />
                <span>
                  Согласен на обработку персональных данных для связи по заявке согласно{' '}
                  <Link href="/privacy" className="font-bold underline underline-offset-4">
                    Политике обработки данных
                  </Link>
                  .
                </span>
              </label>
              {error && (
                <p role="alert" className="rounded-xl bg-danger-100 p-3 text-danger-600">
                  {error}
                </p>
              )}
              <Button size="lg" type="submit" disabled={busy}>
                {busy ? 'Отправляем…' : 'Отправить заявку'}
              </Button>
            </fieldset>
          </form>
        )}
      </div>
      {saved && (
        <dialog
          ref={dialogRef}
          aria-labelledby="event-confirmation-title"
          aria-describedby="event-confirmation-details event-confirmation-notice"
          onClose={() => statusRef.current?.focus({ preventScroll: true })}
          className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-y-auto overscroll-contain rounded-2xl border border-cream-200 bg-background p-5 text-foreground shadow-lifted backdrop:bg-ink/45 sm:p-8"
        >
          <h2
            id="event-confirmation-title"
            className="text-3xl font-black tracking-tight text-teal-700"
          >
            {confirmationTitle}
          </h2>
          <div id="event-confirmation-details" className="mt-4 space-y-1 wrap-anywhere">
            <p className="text-lg font-bold">{title}</p>
            <p>
              <time dateTime={startsAt}>{when}</time> (МСК)
            </p>
          </div>
          <p
            id="event-confirmation-notice"
            className="my-5 rounded-xl bg-cream-50 p-3 text-teal-700"
          >
            <strong className="block">{reservationNotice}</strong> {callbackNotice}
          </p>
          <Button type="button" size="lg" onClick={() => dialogRef.current?.close()}>
            Понятно
          </Button>
        </dialog>
      )}
    </div>
  );
}
