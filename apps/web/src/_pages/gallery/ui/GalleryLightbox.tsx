'use client';

import type { GalleryItemDto } from '@minimishki/shared';

import {
  ContentImage,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/shared/ui';

type GalleryLightboxProps = {
  item: GalleryItemDto;
  index: number;
};

export function GalleryLightbox({ item, index }: GalleryLightboxProps) {
  const description = item.alt ?? item.caption ?? `Фотография из галереи «Минимишек», ${index + 1}`;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          className="group relative block aspect-[4/3] w-full overflow-hidden rounded-[1.75rem] bg-teal-100 text-left shadow-soft transition-transform duration-300 hover:shadow-lifted focus-visible:ring-[3px] focus-visible:ring-teal-600/45 focus-visible:outline-none motion-safe:hover:-translate-y-1"
          aria-label={`Открыть: ${description}`}
        >
          <ContentImage
            src={item.url}
            alt={description}
            fill
            sizes="(min-width: 1280px) 370px, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
            className="object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
          />
          <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-ink/70 to-transparent px-5 pt-14 pb-5 text-sm font-extrabold text-cream-50 opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-visible:opacity-100">
            Открыть фотографию
          </span>
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-5xl gap-0 overscroll-contain bg-teal-700 p-0 sm:p-0 [&>button]:size-11 [&>button]:bg-cream-50 [&>button]:shadow-soft [&>button]:focus-visible:ring-4 [&>button]:focus-visible:ring-honey-400">
        <DialogTitle className="sr-only">{description}</DialogTitle>
        <div className="relative h-[min(78dvh,52rem)]">
          <ContentImage
            src={item.url}
            alt={description}
            fill
            sizes="90vw"
            className="object-contain"
          />
        </div>
        <DialogDescription
          className={
            item.caption === null
              ? 'sr-only'
              : 'bg-cream-50 px-6 py-4 text-base font-bold wrap-anywhere text-teal-700'
          }
        >
          {item.caption ?? description}
        </DialogDescription>
      </DialogContent>
    </Dialog>
  );
}
