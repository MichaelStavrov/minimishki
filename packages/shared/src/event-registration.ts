type RegistrationFields = {
  registrationLabel: string | null;
  registrationUrl: string | null;
};

type AnnouncementUrl = {
  readonly hostname: string;
  readonly pathname: string;
  readonly searchParams: { get(name: string): string | null };
};

// Объявление локально для модуля. При выполнении используется штатный URL браузера или Node.js.
declare const URL: new (input: string) => AnnouncementUrl & {
  readonly protocol: string;
  readonly username: string;
  readonly password: string;
};

/** Телефон берётся только из полей способа записи. */
export function registrationPhone(post: RegistrationFields): string | undefined {
  const url = post.registrationUrl?.trim() ?? '';
  const tel = /^tel:(\+?[\d(][\d ().-]*)(;ext=\d+)?$/i.exec(url);
  if (tel) {
    const digits = tel[1].replace(/\D/g, '');
    if (digits.length > 0 && digits.length <= 15) {
      const number = tel[1].startsWith('+') ? `+${digits}` : digits.replace(/^8(\d{10})$/, '+7$1');
      return `tel:${number}${tel[2] ?? ''}`;
    }
  }
  const phone = post.registrationLabel?.trim().replace(/[ ()-]/g, '');
  if (phone && /^(?:\+7|8)\d{10}$/.test(phone)) return `tel:+7${phone.slice(-10)}`;
  return undefined;
}

export function isVkAnnouncement(url: AnnouncementUrl): boolean {
  if (!/(^|\.)(vk\.com|vk\.ru)$/i.test(url.hostname)) return false;
  if (/^\/wall-?\d+_\d+\/?$/.test(url.pathname)) return true;
  // URLSearchParams уже декодировал %2F в разделитель после идентификатора записи.
  return /^wall-?\d+_\d+(?:$|\/)/.test(url.searchParams.get('w') ?? '');
}

/** Ссылка на анонс ВК может сопровождать телефон. Самостоятельная ссылка записи сохраняет свой сценарий. */
export function isPhoneEvent(
  post: RegistrationFields & { eventStartsAt: Date | string | null },
  now: number,
): boolean {
  const start = post.eventStartsAt;
  if (!start || !(new Date(start).getTime() > now)) return false;
  const phone = registrationPhone(post);
  if (!phone || !/^tel:\+?\d{7,15}(?:;ext=\d+)?$/i.test(phone)) return false;
  const href = post.registrationUrl?.trim();
  if (!href || /^tel:/i.test(href)) return true;
  if (!/^https?:\/\//i.test(href) || /[\s\\]/u.test(href)) return false;
  try {
    const url = new URL(href);
    return (
      /^https?:$/.test(url.protocol) && !url.username && !url.password && isVkAnnouncement(url)
    );
  } catch {
    return false;
  }
}
