const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaClient } = require('@prisma/client');
const { POLICY_VERSION } = require('@minimishki/shared');

const day = 86400000;
const phone = '+70000000001';
const alternatePhone = '8 (000) 000-00-01';
let stage = 'ограничения окружения';

function qaDatabaseUrl() {
  assert.equal(process.platform, 'linux');
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(
    ['http://event-qa-api:3001', 'http://event-qa-api:3001/'].includes(process.env.SERVICE_URL),
  );
  const db = new URL(process.env.DATABASE_URL);
  assert.ok(['postgresql:', 'postgres:'].includes(db.protocol));
  assert.equal(db.hostname, 'event-qa-db');
  assert.ok(!db.port || db.port === '5432');
  assert.equal(db.pathname, '/event_qa');
  assert.ok(!db.hash && (!db.search || db.search === '?schema=public'));
  // Передаём движку заново собранный адрес с фиксированными хостом, базой и схемой.
  const safe = new URL('postgresql://event-qa-db:5432/event_qa?schema=public');
  safe.username = db.username;
  safe.password = db.password;
  return safe.href;
}

let attempts = 0;
async function request(body) {
  const headers = {};
  if (body !== undefined) {
    const challenge = await fetch(new URL('/api/leads/token', process.env.SERVICE_URL), {
      method: 'POST',
    });
    assert.equal(challenge.status, 201);
    headers['X-Lead-Token'] = (await challenge.json()).token;
    headers['content-type'] = 'application/json';
    attempts++;
  }
  const response = await fetch(new URL('/api/leads', process.env.SERVICE_URL), {
    method: body === undefined ? 'GET' : 'POST',
    headers,
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  return { status: response.status, text: await response.text() };
}

function receipt(response) {
  assert.equal(response.status, 201);
  const value = JSON.parse(response.text);
  assert.deepEqual(Object.keys(value), ['id']);
  assert.match(value.id, /^event_[a-f0-9]{64}$/);
  return value.id;
}

async function run() {
  const url = qaDatabaseUrl();
  const prisma = new PrismaClient({ datasources: { db: { url } }, log: [] });
  try {
    stage = 'PostgreSQL 16, схема public и пустые тестовые таблицы';
    const [target] = await prisma.$queryRaw`
      SELECT current_database() AS db, current_schema() AS schema,
             current_setting('server_version_num')::integer AS version
    `;
    assert.equal(target.db, 'event_qa');
    assert.equal(target.schema, 'public');
    assert.equal(Math.floor(target.version / 10000), 16);
    assert.equal(await prisma.post.count(), 0);
    assert.equal(await prisma.lead.count(), 0);
    assert.equal(await prisma.notificationJob.count(), 0);

    stage = 'создание опубликованного телефонного события';
    const now = Date.now();
    const start = new Date(now + 10 * day);
    const eventData = {
      slug: `qa-${randomUUID()}`,
      title: 'Тестовая встреча МиниМишек',
      contentHtml: '<p>Тестовая встреча</p>',
      isPublished: true,
      publishedAt: new Date(now - day),
      eventStartsAt: start,
      registrationLabel: '8 (000) 000-00-00',
      registrationUrl: 'tel:+70000000000',
    };
    const post = await prisma.post.create({ data: eventData });
    const body = {
      postId: post.id,
      eventStartsAt: start.toISOString(),
      phone: '+7 (000) 000-00-01',
      consent: true,
      ticketCount: 2,
      requestId: randomUUID(),
    };
    const submitNew = (overrides = {}) =>
      request({ ...body, requestId: randomUUID(), ...overrides });

    stage = 'два одновременных POST с одним ключом';
    const pair = await Promise.all([request(body), request({ ...body, phone: alternatePhone })]);
    const id = receipt(pair[0]);
    assert.equal(receipt(pair[1]), id);
    assert.equal(await prisma.lead.count(), 1);

    stage = 'снимок события, статус, согласие и единственное уведомление MAX';
    const row = await prisma.lead.findUniqueOrThrow({ where: { id } });
    const when = new Intl.DateTimeFormat('ru-RU', {
      timeZone: 'Europe/Moscow',
      dateStyle: 'long',
      timeStyle: 'short',
    }).format(start);
    assert.equal(row.name, `Запись на «${post.title}»`);
    assert.equal(
      row.comment,
      [
        `Событие: ${post.title}`,
        `Когда: ${when} (МСК)`,
        'Запрошено билетов: 2',
        `Публикация: /news/${post.slug}`,
        `ID события: ${post.id}`,
      ].join('\n'),
    );
    assert.equal(row.status, 'NEW');
    assert.equal(row.phone, phone);
    assert.equal(row.email, null);
    assert.equal(row.consentVersion, POLICY_VERSION);
    assert.ok(row.consentedAt instanceof Date && row.consentedAt.getTime() >= now);
    assert.ok(row.consentedAt.getTime() <= Date.now());
    assert.deepEqual(
      await prisma.notificationJob.findMany({
        select: { leadId: true, channel: true, kind: true },
      }),
      [{ leadId: id, channel: 'MAX', kind: 'LEAD_CREATED_STAFF' }],
    );

    stage = 'закрытый список заявок';
    const anonymous = await request();
    assert.ok([401, 403].includes(anonymous.status));
    for (const field of [id, phone, post.title]) assert.ok(!anonymous.text.includes(field));

    stage = 'проверка телефона';
    assert.equal((await submitNew({ phone: '123456' })).status, 400);

    stage = 'черновик, прошедшее событие и перенос времени';
    const updatePost = (data) => prisma.post.update({ where: { id: post.id }, data });
    await updatePost({ isPublished: false });
    assert.equal((await submitNew()).status, 404);
    const past = new Date(now - day);
    await updatePost({ isPublished: true, eventStartsAt: past });
    assert.equal((await submitNew({ eventStartsAt: past.toISOString() })).status, 409);
    await updatePost({ eventStartsAt: new Date(start.getTime() + day) });
    // Соблюдаем реальный лимит IP без отключения защиты на тестовом сервере.
    assert.equal(attempts, 5);
    await new Promise((resolve) => setTimeout(resolve, 61000));
    assert.equal((await submitNew()).status, 409);
    await updatePost({ eventStartsAt: start });
    assert.equal(await prisma.lead.count(), 1);

    stage = 'одновременные новые заявки на последнее место в часовом лимите';
    const second = receipt(await submitNew({ phone: alternatePhone }));
    const race = await Promise.all([submitNew({ phone }), submitNew({ phone: alternatePhone })]);
    assert.deepEqual(
      race.map((result) => result.status).sort((a, b) => a - b),
      [201, 429],
    );
    const third = receipt(race.find((result) => result.status === 201));
    assert.equal(new Set([id, second, third]).size, 3);
    assert.equal(receipt(await request(body)), id);
    await new Promise((resolve) => setTimeout(resolve, 61000));
    assert.equal((await submitNew()).status, 429);
    assert.equal(await prisma.lead.count({ where: { phone } }), 3);
    assert.equal(await prisma.lead.count(), 3);

    stage = 'отдельные лимиты другого телефона и другого события';
    const foreignId = receipt(await submitNew({ phone: '+44 (20) 7946-0958' }));
    const foreignLead = await prisma.lead.findUniqueOrThrow({ where: { id: foreignId } });
    assert.equal(foreignLead.phone, '+442079460958');
    const other = await prisma.post.create({ data: { ...eventData, slug: `qa-${randomUUID()}` } });
    receipt(await submitNew({ postId: other.id }));
    assert.equal(await prisma.lead.count(), 5);
    assert.equal(await prisma.notificationJob.count(), 5);
    stage = 'два одновременных обращения на занятие с разным оформлением номера';
    const lesson = { name: 'Тест', email: 'qa@example.invalid', consent: true, phone };
    const answers = await Promise.all([
      request(lesson),
      request({ ...lesson, phone: alternatePhone }),
    ]);
    for (const answer of answers) assert.equal(answer.status, 201);
    assert.deepEqual(JSON.parse(answers[0].text), JSON.parse(answers[1].text));
    assert.equal(await prisma.lead.count(), 6);
    assert.equal(await prisma.notificationJob.count(), 8);
    assert.equal(
      await prisma.notificationJob.count({
        where: { channel: 'MAX', kind: 'LEAD_CREATED_STAFF' },
      }),
      6,
    );
  } finally {
    await prisma.$disconnect();
  }
}

run().then(
  () => console.log('Регистрация через HTTP и PostgreSQL 16: проверки пройдены.'),
  () => {
    // Ошибки Prisma и assert могут содержать адрес подключения или данные строки.
    console.error(`Проверка не прошла. Этап: ${stage}.`);
    process.exitCode = 1;
  },
);
