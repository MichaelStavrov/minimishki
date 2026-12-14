'use client';

import { useState } from 'react';
import Image from 'next/image';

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
  const local = src.startsWith('/') && !src.startsWith('//');
  if (failed === src || (!local && !/^https?:\/\//i.test(src))) return fallback ?? null;
  return (
    <div className={'relative overflow-hidden ' + className}>
      <Image
        src={src}
        onError={() => setFailed(src)}
        alt={alt}
        fill
        preload={preload}
        sizes={sizes}
        unoptimized={!local}
        className="object-cover"
      />
    </div>
  );
}
