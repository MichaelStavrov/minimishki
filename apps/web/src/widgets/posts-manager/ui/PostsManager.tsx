'use client';

import Image from 'next/image';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { GalleryItemDto, PostDto } from '@minimishki/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { RichTextEditor } from '@/features/rich-text-editor';

import {
  createPost,
  createPostGalleryItem,
  getAdminPost,
  getAdminPosts,
  removeGalleryItem,
  removePost,
  updateGalleryItem,
  updatePost,
  type PostValues,
} from '@/entities/post';

import { uploadImage } from '@/shared/api';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  ImageUploadField,
  Input,
} from '@/shared/ui';

const textarea =
  'min-h-24 w-full rounded-xl border-2 border-input bg-background px-4 py-3 outline-none focus:border-teal-600 focus:ring-4 focus:ring-teal-100';

const blank = (): PostValues => ({
  slug: '',
  title: '',
  excerpt: null,
  contentHtml: '<p></p>',
  coverUrl: null,
  eventStartsAt: null,
  eventEndsAt: null,
  ageLabel: null,
  priceLabel: null,
  registrationLabel: null,
  registrationUrl: null,
  isPublished: false,
  publishedAt: null,
});

const nullable = (value: string) => value.trim() || null;

export function PostsManager() {
  const client = useQueryClient();
  const [id, setId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [search, setSearch] = useState('');
  const [publication, setPublication] = useState<'ALL' | 'PUBLISHED' | 'DRAFT'>('ALL');
  const list = useQuery({
    queryKey: ['admin-posts', search, publication],
    queryFn: () =>
      getAdminPosts({
        page: 1,
        pageSize: 100,
        search: search || undefined,
        isPublished: publication === 'ALL' ? undefined : publication === 'PUBLISHED',
      }),
  });

  function close() {
    setId(null);
    setCreating(false);
  }

  async function changed() {
    await client.invalidateQueries({ queryKey: ['admin-posts'] });
  }

  return (
    <section>
      <header className="flex flex-wrap items-end justify-between gap-5 border-b border-cream-200 pb-8">
        <div>
          <p className="text-sm font-black tracking-[.14em] text-coral-400 uppercase">Админка</p>
          <h1 className="mt-2 text-4xl font-black text-teal-700">Новости</h1>
          <p className="mt-2 text-muted-foreground">
            Публикации, анонсы событий и фотографии для подробной страницы.
          </p>
        </div>
        <Button onClick={() => setCreating(true)}>Создать новость</Button>
      </header>

      <div className="mt-6 flex flex-wrap gap-4 rounded-2xl border border-cream-200 bg-background p-4">
        <Input
          className="max-w-md"
          value={search}
          placeholder="Поиск по заголовку, анонсу или slug"
          onChange={(event) => setSearch(event.target.value)}
        />
        <label className="grid gap-1 text-sm font-bold text-teal-700">
          Статус
          <select
            className="h-11 rounded-xl border-2 border-input bg-background px-3 outline-none focus:border-teal-600 focus:ring-4 focus:ring-teal-100"
            value={publication}
            onChange={(event) => setPublication(event.target.value as typeof publication)}
          >
            <option value="ALL">Все</option>
            <option value="PUBLISHED">Опубликованные</option>
            <option value="DRAFT">Черновики</option>
          </select>
        </label>
      </div>

      {list.isLoading ? <p className="mt-6">Загружаем новости…</p> : null}
      {list.isError ? <Message>Не удалось загрузить новости.</Message> : null}
      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        {list.data?.items.map((post) => (
          <PostCard key={post.id} post={post} onOpen={() => setId(post.id)} />
        ))}
      </div>
      {list.data?.items.length === 0 ? (
        <p className="border-cream-300 mt-6 rounded-2xl border border-dashed p-8 text-center text-muted-foreground">
          Новостей по этому запросу пока нет.
        </p>
      ) : null}
      <PostDialog
        id={id}
        open={creating || id !== null}
        onClose={close}
        onCreated={(postId) => {
          setCreating(false);
          setId(postId);
        }}
        onChanged={changed}
      />
    </section>
  );
}

function PostCard({ post, onOpen }: { post: PostDto; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="group rounded-2xl border border-cream-200 bg-background p-5 text-left shadow-soft transition hover:-translate-y-0.5 hover:shadow-lifted focus-visible:ring-4 focus-visible:ring-teal-100 focus-visible:outline-none"
      onClick={onOpen}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="truncate text-lg font-black text-teal-700">{post.title}</p>
          <p className="mt-1 truncate text-sm text-muted-foreground">/{post.slug}</p>
        </div>
        <span className={statusClasses(post)}>{statusLabel(post)}</span>
      </div>
      <p className="mt-4 line-clamp-2 text-sm leading-6 text-ink">
        {post.excerpt || 'Краткий анонс не добавлен.'}
      </p>
      <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-xs font-bold text-muted-foreground">
        <span>Обновлено: {formatDate(post.updatedAt)}</span>
        {post.eventStartsAt ? <span>Событие: {formatDate(post.eventStartsAt)}</span> : null}
      </div>
    </button>
  );
}

function PostDialog({
  id,
  open,
  onClose,
  onCreated,
  onChanged,
}: {
  id: string | null;
  open: boolean;
  onClose: () => void;
  onCreated: (id: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const detail = useQuery({
    queryKey: ['admin-posts', 'detail', id],
    queryFn: () => getAdminPost(id!),
    enabled: open && id !== null,
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent className="max-w-5xl">
        <DialogHeader>
          <DialogTitle>{id ? 'Редактировать новость' : 'Новая новость'}</DialogTitle>
          <DialogDescription>
            Сначала сохраните публикацию, затем добавьте фотографии в её галерею.
          </DialogDescription>
        </DialogHeader>
        {id && detail.isLoading ? <p>Загружаем новость…</p> : null}
        {id && detail.isError ? <Message>Не удалось загрузить данные новости.</Message> : null}
        {!id || detail.data ? (
          <PostForm
            key={detail.data?.id ?? 'new'}
            post={detail.data}
            onClose={onClose}
            onCreated={onCreated}
            busy={busy}
            onBusyChange={setBusy}
            onChanged={onChanged}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PostForm({
  post,
  onClose,
  onCreated,
  busy,
  onBusyChange,
  onChanged,
}: {
  post?: PostDto;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
  onCreated: (id: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [values, setValues] = useState<PostValues>(() =>
    post
      ? {
          ...blank(),
          ...post,
          eventStartsAt: toDateTimeLocal(post.eventStartsAt),
          eventEndsAt: toDateTimeLocal(post.eventEndsAt),
          publishedAt: toDateTimeLocal(post.publishedAt),
        }
      : blank(),
  );
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);

  function change<Key extends keyof PostValues>(key: Key, value: PostValues[Key]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    onBusyChange(true);
    setError('');
    setSaving(true);
    try {
      const coverUrl = imageFile ? (await uploadImage(imageFile)).url : values.coverUrl;
      const payload = preparePostValues({ ...values, coverUrl });
      const saved = post ? await updatePost(post.id, payload) : await createPost(payload);
      await onChanged();
      if (post) onClose();
      else onCreated(saved.id);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить новость.');
    } finally {
      onBusyChange(false);
      setSaving(false);
    }
  }

  async function remove() {
    if (!post || !window.confirm(`Удалить новость «${post.title}» вместе с фотографиями галереи?`))
      return;
    setError('');
    onBusyChange(true);
    setDeleting(true);
    try {
      await removePost(post.id);
      await onChanged();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось удалить новость.');
    } finally {
      onBusyChange(false);
      setDeleting(false);
    }
  }

  return (
    <form onSubmit={(event) => void save(event)}>
      <fieldset disabled={busy} className="grid min-w-0 gap-6">
        <div className="grid gap-4 md:grid-cols-[1fr_0.7fr]">
          <Field label="Заголовок">
            <Input
              value={values.title}
              required
              onChange={(event) => change('title', event.target.value)}
            />
          </Field>
          <Field label="Slug для адреса страницы">
            <Input
              value={values.slug}
              required
              pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
              title="Только строчные латинские буквы, цифры и дефисы"
              onChange={(event) => change('slug', event.target.value)}
            />
          </Field>
        </div>
        <Field label="Краткий анонс">
          <textarea
            className={textarea}
            maxLength={1000}
            value={values.excerpt ?? ''}
            onChange={(event) => change('excerpt', event.target.value)}
          />
        </Field>
        <div className="grid gap-2">
          <p className="text-sm font-bold text-teal-700">Текст новости</p>
          <RichTextEditor
            value={values.contentHtml}
            onChange={(contentHtml) => change('contentHtml', contentHtml)}
          />
        </div>
        <ImageUploadField
          label="Обложка для ленты и страницы новости"
          placeholder="https://… или /uploads/cover.jpg"
          value={values.coverUrl ?? ''}
          onChange={(coverUrl) => change('coverUrl', coverUrl)}
          onFileChange={setImageFile}
        />
        <fieldset className="grid gap-4 rounded-2xl border border-cream-200 p-5">
          <legend className="px-2 text-sm font-black text-teal-700">
            Необязательные параметры события
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Начало">
              <Input
                type="datetime-local"
                value={values.eventStartsAt ?? ''}
                onChange={(event) => change('eventStartsAt', event.target.value || null)}
              />
            </Field>
            <Field label="Окончание">
              <Input
                type="datetime-local"
                value={values.eventEndsAt ?? ''}
                onChange={(event) => change('eventEndsAt', event.target.value || null)}
              />
            </Field>
            <Field label="Возраст">
              <Input
                value={values.ageLabel ?? ''}
                placeholder="Например, 4+"
                onChange={(event) => change('ageLabel', event.target.value)}
              />
            </Field>
            <Field label="Цена">
              <Input
                value={values.priceLabel ?? ''}
                placeholder="Например, 1 000 ₽"
                onChange={(event) => change('priceLabel', event.target.value)}
              />
            </Field>
            <Field label="Как записаться">
              <Input
                value={values.registrationLabel ?? ''}
                placeholder="Например, по телефону"
                onChange={(event) => change('registrationLabel', event.target.value)}
              />
            </Field>
            <Field label="Ссылка для записи">
              <Input
                type="text"
                value={values.registrationUrl ?? ''}
                placeholder="https://… или /services"
                onChange={(event) => change('registrationUrl', event.target.value)}
              />
            </Field>
          </div>
        </fieldset>
        <fieldset className="grid gap-4 rounded-2xl bg-cream-50 p-5">
          <legend className="px-2 text-sm font-black text-teal-700">Публикация</legend>
          <label className="flex items-center gap-2 text-sm font-bold text-teal-700">
            <input
              className="size-4 accent-teal-600"
              type="checkbox"
              checked={values.isPublished}
              onChange={(event) => change('isPublished', event.target.checked)}
            />
            Опубликовать на сайте
          </label>
          <Field label="Дата и время публикации">
            <Input
              type="datetime-local"
              value={values.publishedAt ?? ''}
              onChange={(event) => change('publishedAt', event.target.value || null)}
            />
          </Field>
          <p className="text-sm leading-6 text-muted-foreground">
            Оставьте дату пустой при публикации — сайт установит текущее время. Будущая дата отложит
            появление новости.
          </p>
        </fieldset>
        {post ? (
          <GalleryEditor post={post} onChanged={onChanged} onBusyChange={onBusyChange} />
        ) : null}
        {error ? <Message>{error}</Message> : null}
        <div className="flex flex-wrap justify-between gap-3 border-t border-cream-200 pt-5">
          {post ? (
            <Button
              type="button"
              variant="destructive"
              disabled={saving || deleting || busy}
              onClick={() => void remove()}
            >
              {deleting ? 'Удаляем…' : 'Удалить новость'}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="outline"
              disabled={saving || deleting || busy}
              onClick={onClose}
            >
              Отмена
            </Button>
            <Button type="submit" disabled={saving || deleting || busy}>
              {saving ? 'Сохраняем…' : post ? 'Сохранить' : 'Сохранить и добавить фото'}
            </Button>
          </div>
        </div>
      </fieldset>
    </form>
  );
}

function GalleryEditor({
  post,
  onChanged,
  onBusyChange,
}: {
  post: PostDto;
  onChanged: () => Promise<void>;
  onBusyChange: (busy: boolean) => void;
}) {
  const [url, setUrl] = useState('');
  const [alt, setAlt] = useState('');
  const [caption, setCaption] = useState('');
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const previewUrls = useRef(new Set<string>());
  const [files, setFiles] = useState<{ file: File; previewUrl: string; url?: string }[]>([]);

  useEffect(() => {
    const urls = previewUrls.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);
  const [progress, setProgress] = useState('');
  const [notice, setNotice] = useState('');
  const gallery = post.gallery ?? [];

  function queueFiles(selected: FileList | null) {
    if (!selected?.length) return;
    setError('');
    setNotice('');
    const next = Array.from(selected);
    const invalid = next.find(
      (file) =>
        !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
        file.size > 10 * 1024 * 1024 ||
        file.size === 0,
    );
    if (invalid) {
      setError('«' + invalid.name + '»: выберите JPEG, PNG или WebP размером до 10 МБ.');
      return;
    }
    for (const item of files) discardPreview(item.previewUrl);
    setFiles(
      next.map((file) => {
        const previewUrl = URL.createObjectURL(file);
        previewUrls.current.add(previewUrl);
        return { file, previewUrl };
      }),
    );
  }

  function discardPreview(previewUrl: string) {
    URL.revokeObjectURL(previewUrl);
    previewUrls.current.delete(previewUrl);
  }

  async function addPhotos(batch: boolean) {
    if (adding || (batch && files.length === 0)) return;
    setError('');
    setNotice('');
    if (!batch && !url.trim()) {
      setError('Укажите URL фотографии.');
      return;
    }
    setAdding(true);
    onBusyChange(true);
    const queue = files.map((item) => ({ ...item }));
    const total = batch ? queue.length : 1;
    let added = 0;
    let nextSort = Math.max(0, ...gallery.map((item) => item.sortOrder)) + 10;
    async function append(imageUrl: string, imageAlt: string | null, imageCaption: string | null) {
      await createPostGalleryItem({
        url: imageUrl,
        alt: imageAlt,
        caption: imageCaption,
        isPublished: true,
        sortOrder: nextSort,
        postId: post.id,
      });
      nextSort += 10;
      added += 1;
    }

    try {
      if (batch) {
        while (queue.length) {
          const item = queue[0];
          setProgress('Добавляем фото ' + (added + 1) + ' из ' + total + '…');
          item.url ??= (await uploadImage(item.file)).url;
          await append(item.url, null, null);
          queue.shift();
          discardPreview(item.previewUrl);
          setFiles([...queue]);
        }
      } else {
        await append(url.trim(), nullable(alt), nullable(caption));
        setUrl('');
        setAlt('');
        setCaption('');
      }
      setNotice('Добавлено фото: ' + added + '.');
    } catch (reason) {
      if (batch) setFiles(queue);
      const message = reason instanceof Error ? reason.message : 'Не удалось добавить фотографию.';
      setError(added ? 'Добавлено ' + added + ' из ' + total + '. ' + message : message);
    } finally {
      try {
        if (added) await onChanged();
      } catch {
        setError('Фото сохранены, но список не обновился. Откройте новость заново.');
      } finally {
        setProgress('');
        setAdding(false);
        onBusyChange(false);
      }
    }
  }
  async function movePhoto(index: number, direction: -1 | 1) {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= gallery.length) return;
    setError('');
    const reordered = [...gallery];
    [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
    try {
      onBusyChange(true);
      const results = await Promise.allSettled(
        reordered.map((item, itemIndex) =>
          updateGalleryItem(item.id, { sortOrder: (itemIndex + 1) * 10 }),
        ),
      );
      await onChanged();
      if (results.some((result) => result.status === 'rejected')) {
        setError('Не все изменения порядка сохранены. Проверьте список и повторите действие.');
      }
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : 'Не удалось сохранить порядок фотографий.',
      );
    } finally {
      onBusyChange(false);
    }
  }

  return (
    <fieldset disabled={adding} className="grid gap-5 rounded-2xl border border-cream-200 p-5">
      <legend className="px-2 text-sm font-black text-teal-700">Галерея новости</legend>
      <p className="text-sm leading-6 text-muted-foreground">
        Фото галереи видны только на странице новости. Обложка загружается отдельно.
      </p>
      <div className="grid gap-3 rounded-xl bg-cream-50 p-4">
        <input
          ref={picker}
          className="sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          aria-label="Фото для галереи новости"
          tabIndex={-1}
          onChange={(event) => {
            queueFiles(event.currentTarget.files);
            event.currentTarget.value = '';
          }}
        />
        <div className="flex flex-wrap gap-3">
          <Button type="button" variant="outline" onClick={() => picker.current?.click()}>
            Выбрать фото
          </Button>
          {files.length ? (
            <Button type="button" variant="secondary" onClick={() => void addPhotos(true)}>
              Загрузить фото ({files.length})
            </Button>
          ) : null}
        </div>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {progress ||
            (files.length
              ? 'Выбрано фото: ' + files.length
              : 'JPEG, PNG или WebP, до 10 МБ на файл.')}
        </p>
        {files.length ? (
          <ul aria-label="Фото перед загрузкой" className="grid grid-cols-2 gap-3 md:grid-cols-3">
            {files.map(({ file, previewUrl }) => (
              <li key={previewUrl} className="min-w-0">
                <PhotoPreview src={previewUrl} alt={file.name} />
                <p className="mt-1 text-xs break-all text-teal-700">{file.name}</p>
              </li>
            ))}
          </ul>
        ) : null}
        <details className="grid gap-3">
          <summary className="cursor-pointer text-sm font-bold text-teal-700">
            Добавить по ссылке
          </summary>
          <div className="mt-3 grid gap-3 md:grid-cols-3">
            <Input
              aria-label="Ссылка на фотографию"
              value={url}
              placeholder="https://… или /uploads/photo.jpg"
              onChange={(event) => setUrl(event.target.value)}
            />
            <Input
              aria-label="Описание фотографии"
              value={alt}
              placeholder="Alt-текст"
              onChange={(event) => setAlt(event.target.value)}
            />
            <Input
              aria-label="Подпись к фотографии"
              value={caption}
              placeholder="Подпись"
              onChange={(event) => setCaption(event.target.value)}
            />
          </div>
          <Button
            className="mt-3"
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => void addPhotos(false)}
          >
            Добавить фотографию
          </Button>
        </details>
      </div>
      {notice ? (
        <p role="status" className="text-sm font-bold text-teal-700">
          {notice}
        </p>
      ) : null}{' '}
      <div className="grid gap-4 sm:grid-cols-2">
        {gallery.map((item, index) => (
          <GalleryCard
            key={item.id}
            item={item}
            first={index === 0}
            last={index === gallery.length - 1}
            onMove={(direction) => void movePhoto(index, direction)}
            onBusyChange={onBusyChange}
            onChanged={onChanged}
          />
        ))}
      </div>
      {!gallery.length ? (
        <p className="border-cream-300 rounded-xl border border-dashed p-5 text-center text-sm text-muted-foreground">
          В этой новости пока нет фотографий.
        </p>
      ) : null}
      {error ? <Message>{error}</Message> : null}
    </fieldset>
  );
}

function PhotoPreview({ src, alt }: { src: string; alt: string }) {
  const [broken, setBroken] = useState(false);

  return (
    <div className="relative grid aspect-[4/3] place-items-center overflow-hidden rounded-lg bg-cream-100">
      {broken ? (
        <p className="px-2 text-center text-xs text-muted-foreground">Превью недоступно</p>
      ) : (
        <Image
          src={src}
          alt={alt}
          fill
          unoptimized
          className="object-contain"
          onError={() => setBroken(true)}
        />
      )}
    </div>
  );
}

function GalleryCard({
  item,
  first,
  last,
  onMove,
  onBusyChange,
  onChanged,
}: {
  item: GalleryItemDto;
  first: boolean;
  last: boolean;
  onBusyChange: (busy: boolean) => void;
  onMove: (direction: -1 | 1) => void;
  onChanged: () => Promise<void>;
}) {
  const [alt, setAlt] = useState(item.alt ?? '');
  const [caption, setCaption] = useState(item.caption ?? '');
  const [published, setPublished] = useState(item.isPublished);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function save() {
    onBusyChange(true);
    setError('');
    setSaving(true);
    try {
      await updateGalleryItem(item.id, {
        alt: nullable(alt),
        caption: nullable(caption),
        isPublished: published,
      });
      await onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось сохранить фотографию.');
    } finally {
      onBusyChange(false);
      setSaving(false);
    }
  }

  async function remove() {
    if (!window.confirm('Удалить фотографию из галереи?')) return;
    onBusyChange(true);
    setError('');
    setDeleting(true);
    try {
      await removeGalleryItem(item.id);
      await onChanged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Не удалось удалить фотографию.');
    } finally {
      onBusyChange(false);
      setDeleting(false);
    }
  }

  return (
    <article className="grid min-w-0 gap-3 rounded-xl border border-cream-200 bg-background p-4">
      <PhotoPreview
        key={item.url}
        src={item.url}
        alt={item.alt || item.caption || 'Фото галереи'}
      />
      <div className="flex items-start justify-between gap-3">
        <a
          className="min-w-0 truncate text-sm font-bold text-teal-700 underline"
          href={item.url}
          target="_blank"
          rel="noreferrer"
        >
          {item.url}
        </a>
        <span
          className={
            item.isPublished
              ? 'rounded-full bg-teal-100 px-2 py-1 text-xs font-bold text-teal-700'
              : 'rounded-full bg-honey-100 px-2 py-1 text-xs font-bold text-ink'
          }
        >
          {item.isPublished ? 'На сайте' : 'Скрыта'}
        </span>
      </div>
      <Input value={alt} placeholder="Alt-текст" onChange={(event) => setAlt(event.target.value)} />
      <Input
        value={caption}
        placeholder="Подпись"
        onChange={(event) => setCaption(event.target.value)}
      />
      <label className="flex items-center gap-2 text-sm font-bold text-teal-700">
        <input
          className="size-4 accent-teal-600"
          type="checkbox"
          checked={published}
          onChange={(event) => setPublished(event.target.checked)}
        />
        Показывать на сайте
      </label>
      {error ? <Message>{error}</Message> : null}
      <div className="flex flex-wrap justify-between gap-2">
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={first || saving || deleting}
            onClick={() => onMove(-1)}
          >
            ← Выше
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={last || saving || deleting}
            onClick={() => onMove(1)}
          >
            Ниже →
          </Button>
        </div>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="destructive"
            size="xs"
            disabled={saving || deleting}
            onClick={() => void remove()}
          >
            {deleting ? '…' : 'Удалить'}
          </Button>
          <Button type="button" size="xs" disabled={saving || deleting} onClick={() => void save()}>
            {saving ? '…' : 'Сохранить'}
          </Button>
        </div>
      </div>
    </article>
  );
}

function preparePostValues(values: PostValues): PostValues {
  const publishedAt = values.publishedAt ? new Date(values.publishedAt).toISOString() : null;
  return {
    ...values,
    slug: values.slug.trim(),
    title: values.title.trim(),
    excerpt: nullable(values.excerpt ?? ''),
    coverUrl: nullable(values.coverUrl ?? ''),
    eventStartsAt: values.eventStartsAt ? new Date(values.eventStartsAt).toISOString() : null,
    eventEndsAt: values.eventEndsAt ? new Date(values.eventEndsAt).toISOString() : null,
    ageLabel: nullable(values.ageLabel ?? ''),
    priceLabel: nullable(values.priceLabel ?? ''),
    registrationLabel: nullable(values.registrationLabel ?? ''),
    registrationUrl: nullable(values.registrationUrl ?? ''),
    publishedAt: values.isPublished && !publishedAt ? undefined : publishedAt,
  };
}

function toDateTimeLocal(value: string | null): string | null {
  if (value === null) return null;
  const date = new Date(value);
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60_000).toISOString().slice(0, 16);
}

function statusLabel(post: PostDto): string {
  if (!post.isPublished) return 'Черновик';
  if (post.publishedAt && new Date(post.publishedAt) > new Date()) return 'Запланирована';
  return 'На сайте';
}

function statusClasses(post: PostDto): string {
  return post.isPublished && (!post.publishedAt || new Date(post.publishedAt) <= new Date())
    ? 'shrink-0 rounded-full bg-teal-100 px-3 py-1 text-xs font-bold text-teal-700'
    : 'shrink-0 rounded-full bg-honey-100 px-3 py-1 text-xs font-bold text-ink';
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-2 text-sm font-bold text-teal-700">
      {label}
      {children}
    </label>
  );
}

function Message({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-xl bg-danger-100 p-4 text-sm font-bold text-danger-600">{children}</p>
  );
}
