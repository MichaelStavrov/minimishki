'use client';

import { useState } from 'react';

import { ContentImage } from './content-image';

type CenterPhotoProps = {
  src: string;
  alt?: string;
  sizes: string;
  className: string;
  preload?: boolean;
  fallback?: string;
};

export function CenterPhoto({
  src,
  alt = '',
  sizes,
  className,
  preload,
  fallback,
}: CenterPhotoProps) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === src) return fallback ?? null;
  return (
    <div className={'relative overflow-hidden ' + className}>
      <ContentImage
        src={src}
        onError={() => setFailed(src)}
        alt={alt}
        fill
        preload={preload}
        sizes={sizes}
        className="object-cover"
      />
    </div>
  );
}
