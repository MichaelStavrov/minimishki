import Image, { type ImageProps } from 'next/image';

/** Внешние изображения из админки загружает браузер без проксирования через Next.js. */
export function ContentImage({ src, alt, ...props }: ImageProps & { src: string }) {
  if (!src || /[\\\s]/u.test(src)) return null;
  const local = src.startsWith('/') && !src.startsWith('//');
  if (!local && !/^https?:\/\//i.test(src)) return null;
  return <Image {...props} src={src} alt={alt} unoptimized={!local} />;
}
