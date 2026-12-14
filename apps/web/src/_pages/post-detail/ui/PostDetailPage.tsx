import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  isPhoneEvent,
  isVkAnnouncement,
  registrationPhone,
  type PostDto,
} from '@minimishki/shared';

import { EventLeadForm } from '@/features/submit-lead';

import { getPostBySlug } from '@/entities/post/index.server';

import { ApiError } from '@/shared/api/index.server';
import { ContentImage, Button } from '@/shared/ui';

type PostDetailPageProps = { slug: string };
type Action = { href: string; label: string };
type Registration = { primary?: Action; secondary?: Action; note?: string };

const leadAction: Action = { href: '/#lead', label: 'Оставить заявку' };
const focusRing =
  'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-current';
const heroLink = `w-fit rounded-sm font-bold text-cream-50 underline underline-offset-4 ${focusRing}`;

const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Moscow',
});
const timeFormat = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Moscow',
});

export async function PostDetailPage({ slug }: PostDetailPageProps) {
  const { post, now } = await loadPost(slug);
  const event = eventDate(post.eventStartsAt, post.eventEndsAt);
  const published = parseDate(post.publishedAt);
  const dateLabel = event ?? (published ? dateFormat.format(published) : null);
  const { primary, secondary, note } = getRegistration(post);
  const booking =
    event && post.eventStartsAt && primary && isPhoneEvent(post, now)
      ? {
          postId: post.id,
          title: post.title,
          startsAt: post.eventStartsAt,
          when: event,
          phoneHref: primary.href,
        }
      : null;
  const facts = [
    { label: 'Возраст', value: post.ageLabel },
    { label: 'Стоимость', value: post.priceLabel },
  ].filter(({ value }) => value?.trim());
  const gallery = post.gallery ?? [];

  return (
    <main>
      <section className="bg-teal-700 px-5 py-5 text-cream-50 sm:px-8 lg:py-8">
        <div className="mx-auto max-w-7xl">
          <Link href="/news" className={`inline-flex text-sm ${heroLink}`}>
            ← Все новости
          </Link>
          <div
            className={`mt-4 grid items-center gap-5 lg:gap-12 ${post.coverUrl === null ? '' : 'lg:grid-cols-[1.1fr_0.9fr]'}`}
          >
            <div className="min-w-0 space-y-3">
              {dateLabel && (
                <p className="text-sm font-bold text-honey-400">
                  {event ? 'Когда' : 'Опубликовано'} · {dateLabel}
                </p>
              )}
              <h1 className="max-w-3xl text-3xl leading-tight font-black tracking-tight wrap-break-word sm:text-4xl lg:text-5xl">
                {post.title}
              </h1>
              {facts.length > 0 && (
                <dl className="flex flex-wrap gap-x-6 gap-y-2">
                  {facts.map(({ label, value }) => (
                    <div key={label} className="max-w-full">
                      <dt className="text-sm text-cream-100">{label}</dt>
                      <dd className="font-extrabold wrap-break-word">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {note && <p className="text-sm text-cream-100">Запись · {note}</p>}
              {booking ? (
                <EventLeadForm key={`${post.id}:${booking.startsAt}`} {...booking}>
                  {secondary && <ActionLink action={secondary} className={heroLink} />}
                </EventLeadForm>
              ) : (
                primary && (
                  <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
                    <ActionButton action={primary} />
                    {secondary && <ActionLink action={secondary} className={heroLink} />}
                  </div>
                )
              )}
              {post.excerpt?.trim() && (
                <p className="max-w-2xl leading-relaxed text-cream-100 sm:text-lg">
                  {post.excerpt}
                </p>
              )}
            </div>
            <HeroMedia post={post} />
          </div>
        </div>
      </section>

      <section className="px-5 py-8 sm:px-8 sm:py-12">
        <article
          className={[
            'mx-auto max-w-3xl overflow-x-auto text-base leading-7 text-teal-700 sm:text-lg sm:leading-8',
            '[&_h2]:mt-7 [&_h2]:mb-2 [&_h2]:text-2xl [&_h2]:leading-tight [&_h2]:font-black [&_p]:my-3',
            '[&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:text-xl [&_h3]:leading-snug [&_h3]:font-bold',
            '[&_ol]:my-3 [&_ol]:list-decimal [&_ol]:pl-6 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6',
            '[&_li+li]:mt-1 [&_li>p]:my-1 [&_table]:my-5 [&_table]:w-full [&_table]:border-collapse',
            '[&_:is(td,th)]:border [&_td]:align-top [&_th]:bg-teal-50 [&_th]:text-start',
            '[&_:is(td,th)]:border-teal-700/25 [&_:is(td,th)]:px-3 [&_:is(td,th)]:py-2',
            '[&_a]:font-bold [&_a]:underline [&_a]:underline-offset-4 [&_a:focus-visible]:outline-2',
            '[&_a:focus-visible]:outline-offset-2 [&>:first-child]:mt-0 [&>:last-child]:mb-0',
          ].join(' ')}
          dangerouslySetInnerHTML={{ __html: post.contentHtml }}
        />
      </section>

      {gallery.length > 0 && (
        <section className="bg-teal-50 px-5 py-7 sm:px-8 sm:py-10">
          <div className="mx-auto max-w-7xl">
            <h2 className="text-2xl font-black tracking-tight text-teal-700">Фотографии</h2>
            <div
              className={`mt-4 grid gap-3 ${gallery.length === 1 ? 'max-w-64' : 'grid-cols-2 sm:gap-5 lg:grid-cols-3'}`}
            >
              {gallery.map((item) => (
                <figure key={item.id} className="min-w-0 overflow-hidden rounded-xl bg-teal-700">
                  <div className="relative aspect-[4/3]">
                    <ContentImage
                      src={item.url}
                      alt={item.alt ?? item.caption ?? `Фотография к новости «${post.title}»`}
                      fill
                      sizes="(min-width: 1024px) 370px, 50vw"
                      className="object-contain"
                    />
                  </div>
                  {item.caption && (
                    <figcaption className="px-3 py-2 text-sm leading-snug text-cream-50">
                      {item.caption}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          </div>
        </section>
      )}

      <footer className="px-5 py-8 sm:px-8">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-4 rounded-2xl bg-honey-100 p-5 text-teal-700">
          <p className="text-xl font-black">{primary ? post.title : 'Хотите к нам?'}</p>
          <ActionButton
            action={
              booking
                ? { href: '#event-registration', label: 'К форме записи' }
                : (primary ?? leadAction)
            }
          />
        </div>
      </footer>
    </main>
  );
}

function HeroMedia({ post }: { post: PostDto }) {
  const coverUrl = post.coverUrl;
  if (coverUrl === null) return null;

  return (
    <div className="relative h-[min(60vw,20rem)] w-full overflow-hidden rounded-2xl bg-cream-100/10 lg:h-[28rem]">
      <ContentImage
        src={coverUrl}
        alt=""
        fill
        preload
        sizes="(min-width: 1024px) 42vw, 100vw"
        className="object-contain"
      />
    </div>
  );
}

function ActionLink({ action, className }: { action: Action; className?: string }) {
  return action.href.startsWith('/') ? (
    <Link href={action.href} className={className}>
      {action.label}
    </Link>
  ) : (
    <a href={action.href} className={className}>
      {action.label}
    </a>
  );
}

function ActionButton({ action }: { action: Action }) {
  return (
    <Button
      asChild
      size="lg"
      className="h-auto min-h-11 max-w-full py-2 text-center whitespace-normal"
    >
      <ActionLink action={action} className={focusRing} />
    </Button>
  );
}

function getRegistration(post: PostDto): Registration {
  const label = post.registrationLabel?.trim();
  const url = post.registrationUrl?.trim() ?? '';
  const phone = registrationPhone(post);
  const destination = registrationDestination(url);
  if (phone)
    return { primary: { href: phone, label: 'Позвонить и забронировать' }, secondary: destination };
  if (destination) return { primary: { ...destination, label: label || destination.label } };
  return { note: label };
}

function registrationDestination(href: string): Action | undefined {
  if (/[\s\\]/u.test(href)) return;
  if (href.startsWith('/') && !href.startsWith('//')) return { href, label: 'Подробнее о записи' };
  if (/^mailto:[^@/?#]+@[^@/?#]+(?:\?[^#]*)?$/i.test(href))
    return { href, label: 'Написать письмо' };
  if (!/^https?:\/\//i.test(href)) return;
  try {
    const url = new URL(href);
    if (url.username || url.password) return;
    return {
      href: url.href,
      label: isVkAnnouncement(url) ? 'Анонс во ВКонтакте' : 'Подробнее о записи',
    };
  } catch {
    return;
  }
}

function parseDate(value: string | null) {
  if (!value?.trim()) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function eventDate(startValue: string | null, endValue: string | null) {
  const start = parseDate(startValue);
  if (!start) return null;
  const firstDay = dateFormat.format(start);
  const first = `${firstDay}, ${timeFormat.format(start)}`;
  const end = parseDate(endValue);
  if (!end || end <= start) return first;
  const lastDay = dateFormat.format(end);
  return firstDay === lastDay
    ? `${first}–${timeFormat.format(end)}`
    : `${first} — ${lastDay}, ${timeFormat.format(end)}`;
}

async function loadPost(slug: string): Promise<{ post: PostDto; now: number }> {
  try {
    const post = await getPostBySlug(slug);
    return { post, now: Date.now() };
  } catch (error) {
    if (error instanceof ApiError && error.statusCode === 404) notFound();
    throw error;
  }
}
