const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { mkdir, writeFile, unlink } = require('node:fs/promises');
require('reflect-metadata');
const { ValidationPipe } = require('@nestjs/common');
const { SiteSettingsService } = require('../dist/modules/site-settings/site-settings.service');
const {
  UpdateSiteSettingsDto,
} = require('../dist/modules/site-settings/dto/update-site-settings.dto');
const { UPLOADS_DIRECTORY } = require('../dist/modules/uploads/uploads.constants');

const pipe = new ValidationPipe({ whitelist: true, transform: true });
const parse = (data) => pipe.transform(data, { type: 'body', metatype: UpdateSiteSettingsDto });

test('Настройки принимают только внутренние пути фотографий', async () => {
  for (const value of ['https://example.org/a.jpg', '/uploads/../a.webp', '/uploads/file.svg', 1]) {
    await assert.rejects(parse({ homePhotoUrl: value }), { status: 400 });
  }
  assert.equal((await parse({ administratorPhotoUrl: '  ' })).administratorPhotoUrl, null);
});

test('Частичное сохранение проверяет наличие снимка и оставляет контакты без изменений', async (t) => {
  const updates = [];
  const service = new SiteSettingsService({
    siteSettings: {
      upsert: async ({ update }) => {
        updates.push(update);
        return update;
      },
    },
  });
  const name = randomUUID() + '.webp';
  const path = join(UPLOADS_DIRECTORY, name);
  const dto = await parse({ hallPhotoUrl: '/uploads/' + name });
  await assert.rejects(service.update(dto), { status: 400 });
  assert.equal(updates.length, 0);
  await mkdir(UPLOADS_DIRECTORY, { recursive: true });
  await writeFile(
    path,
    Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64'),
    { flag: 'wx' },
  );
  t.after(() => unlink(path));
  await service.update(dto);
  assert.equal(updates[0].hallPhotoUrl, dto.hallPhotoUrl);
  assert.equal(updates[0].phone, undefined);
  await service.update(await parse({ hallPhotoUrl: '' }));
  assert.equal(updates[1].hallPhotoUrl, null);
});
