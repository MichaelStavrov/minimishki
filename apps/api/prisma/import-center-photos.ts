import 'dotenv/config';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PrismaClient, Prisma } from '@prisma/client';

const gallery = [
  [58, 'Зал с логотипом, диваном и праздничным столом'],
  [50, 'Двое детей строят башни из цветных стаканчиков'],
  [48, 'Ведущие и дети с праздничными табличками'],
  [59, 'Игровая зона с лабиринтом и горкой'],
  [53, 'Руки детей, бумага и цветные карандаши'],
  [9, 'Сервировка детского стола в розовых тонах'],
  [34, 'Дети играют с верёвкой и кубиками на зелёном ковре'],
  [16, 'Дети и взрослые мастерят за длинным столом'],
  [8, 'Большой мыльный пузырь вокруг ребёнка'],
  [32, 'Дети собирают разноцветные башни за столом'],
  [24, 'Ребёнок идёт по яркой дорожке рядом с ведущей'],
  [25, 'Гости праздника среди серебристых лент'],
  [35, 'Плюшевый мишка и кресло в фотозоне'],
  [5, 'Дети поднимают руки под гирляндой флажков'],
  [26, 'Светящиеся полоски бумаги взлетают в синем свете'],
  [52, 'Дети рисуют за столом'],
  [43, 'Дети в разноцветных бумажных лентах'],
  [42, 'Разноцветные полоски бумаги в свете дискотеки'],
] as const;

const url = (id: number) => `/uploads/center-202612-${id}.webp`;
const settings = {
  administratorName: 'Ульяна',
  homePhotoUrl: url(50),
  administratorPhotoUrl: url(12),
  hallPhotoUrl: url(58),
  playroomPhotoUrl: url(59),
  animationPhotoUrl: url(48),
  bubblePhotoUrl: url(8),
  paperPhotoUrl: url(25),
  discoPhotoUrl: url(26),
  tablePhotoUrl: url(9),
  balloonsPhotoUrl: url(1),
};
const teacher = {
  slug: 'olesya',
  fullName: 'Олеся',
  position: 'Воспитатель',
  photoUrl: url(11),
  isPublished: true,
};
const prisma = new PrismaClient();

async function main() {
  const connection = new URL(process.env.DATABASE_URL ?? '');
  if (
    process.env.NODE_ENV === 'production' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname)
  ) {
    throw new Error('Импорт разрешён только в локальную базу.');
  }
  const paths = new Set([
    teacher.photoUrl,
    ...gallery.map(([id]) => url(id)),
    ...Object.values(settings).filter((value) => value.startsWith('/uploads/')),
  ]);
  for (const path of paths) {
    const file = await stat(resolve(__dirname, '..', '.' + path));
    if (!file.isFile() || !file.size) throw new Error('Проверьте файл ' + path);
  }
  const apply = process.argv.includes('--apply');
  await prisma.$transaction(
    async (tx) => {
      const current = await tx.siteSettings.findUnique({ where: { id: 1 } });
      for (const key of Object.keys(settings) as (keyof typeof settings)[]) {
        if (current?.[key] && current[key] !== settings[key])
          throw new Error('Уже заполнено поле ' + key);
      }
      const teachers = await tx.teacher.findMany({
        where: { OR: [{ slug: teacher.slug }, { fullName: teacher.fullName }] },
      });
      const [existing] = teachers;
      if (
        teachers.length > 1 ||
        (existing &&
          (existing.slug !== teacher.slug ||
            existing.photoUrl !== teacher.photoUrl ||
            existing.fullName !== teacher.fullName ||
            existing.position !== teacher.position ||
            !existing.isPublished ||
            existing.archivedAt !== null))
      )
        throw new Error('Проверьте существующую карточку воспитателя.');
      const items = await tx.galleryItem.findMany({ where: { postId: null, serviceId: null } });
      const photos = gallery.map(([id, alt], index) => ({
        url: url(id),
        alt,
        sortOrder: (index + 1) * 10,
        isPublished: true,
      }));
      if (
        new Set(items.map((item) => item.url)).size !== items.length ||
        items.some(
          (item) =>
            !photos.some(
              (photo) =>
                photo.url === item.url && photo.sortOrder === item.sortOrder && item.isPublished,
            ),
        )
      )
        throw new Error(
          'Состав, порядок или видимость снимков изменились. Проверьте галерею вручную.',
        );
      const missing = photos.filter((photo) => !items.some((item) => item.url === photo.url));
      process.stdout.write(
        `Проверено файлов: ${paths.size}. Новых фото галереи: ${missing.length}. Режим: ${apply ? 'запись' : 'проверка'}.\n`,
      );
      if (!apply) return;
      if (!current || Object.keys(settings).some((key) => !current[key as keyof typeof settings]))
        await tx.siteSettings.upsert({
          where: { id: 1 },
          create: { id: 1, ...settings },
          update: settings,
        });
      if (!existing) await tx.teacher.create({ data: teacher });
      if (missing.length) await tx.galleryItem.createMany({ data: missing });
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
  );
}

main()
  .catch((error: unknown) => {
    process.stderr.write((error instanceof Error ? error.message : 'Ошибка импорта') + '\n');
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
