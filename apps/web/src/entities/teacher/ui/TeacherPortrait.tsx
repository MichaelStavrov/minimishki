import type { TeacherDto } from '@minimishki/shared';

import { CenterPhoto } from '@/shared/ui';

type Props = {
  teacher: Pick<TeacherDto, 'fullName' | 'photoUrl'>;
  sizes: string;
  className: string;
};

export function TeacherPortrait({ teacher, sizes, className }: Props) {
  const initials = teacher.fullName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('');
  return (
    <div
      aria-hidden="true"
      className={
        'flex shrink-0 items-center justify-center overflow-hidden bg-teal-700 font-black text-cream-50 ' +
        className
      }
    >
      {teacher.photoUrl ? (
        <CenterPhoto
          src={teacher.photoUrl}
          sizes={sizes}
          className="size-full"
          fallback={initials}
        />
      ) : (
        initials
      )}
    </div>
  );
}
