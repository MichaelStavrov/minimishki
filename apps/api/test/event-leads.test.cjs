const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
require('reflect-metadata');
const { POLICY_VERSION } = require('@minimishki/shared');
const { Module, ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { PrismaService } = require('../dist/prisma/prisma.service');
const { LeadGuard, LeadProtection } = require('../dist/modules/leads/lead-protection');
const { PublicLeadPipe } = require('../dist/modules/leads/dto/event-lead.dto');
const { LeadsController } = require('../dist/modules/leads/leads.controller');
const { LeadsService } = require('../dist/modules/leads/leads.service');
const { EventLeadsService } = require('../dist/modules/leads/event-leads.service');
const { NotificationsService } = require('../dist/modules/notifications/notifications.service');
const { NotificationsProcessor } = require('../dist/modules/notifications/notifications.processor');

function fixture() {
  const future = new Date(Date.now() + 7 * 86400000);
  future.setUTCHours(9, 30, 0, 0);
  const post = {
    id: 'post-fixture',
    slug: 'fixture',
    title: 'Встреча',
    eventStartsAt: future,
    eventEndsAt: null,
    registrationUrl: 'https://vk.com/wall-1_2',
    registrationLabel: '8 (000) 000-00-00',
    isPublished: true,
    publishedAt: new Date(0),
  };
  const body = {
    postId: post.id,
    eventStartsAt: future.toISOString(),
    requestId: randomUUID(),
    phone: '+7 (000) 000-00-01',
    consent: true,
  };
  const rows = new Map();
  const jobs = [];
  const tx = {
    notificationJob: { createMany: async ({ data }) => jobs.push(...data) },
    async $queryRaw(query) {
      if (query.sql.includes('pg_advisory_xact_lock')) return [];
      if (query.sql.includes('FROM "Service"'))
        return query.values[0] === 'lesson' ? [{ id: 'lesson' }] : [];
      assert.match(query.sql, /"isPublished" = true/);
      assert.match(query.sql, /"publishedAt" <= CURRENT_TIMESTAMP/);
      assert.match(query.sql, /FOR UPDATE/);
      return query.values[0] === post.id &&
        post.isPublished &&
        post.publishedAt &&
        post.publishedAt <= new Date()
        ? [post]
        : [];
    },
    lead: {
      async findMany({ where }) {
        return [...rows.values()].filter(
          (row) =>
            row.phoneKey === where.phoneKey &&
            row.createdAt >= where.createdAt.gte &&
            (where.status === 'SPAM' ? row.status === 'SPAM' : row.status !== where.status.not),
        );
      },
      async findFirst({ where, select }) {
        const id = where.id.in.find((key) => rows.has(key));
        return id ? tx.lead.findUnique({ where: { id }, select }) : null;
      },
      async findUnique({ where, select }) {
        const row = rows.get(where.id);
        if (!row) return null;
        return Object.fromEntries(Object.keys(select).map((key) => [key, row[key] ?? null]));
      },
      async count({ where }) {
        assert.equal(where.id.startsWith, 'event\\_');
        assert.equal(where.comment.endsWith, `\nID события: ${post.id}`);
        return [...rows.values()].filter(
          (row) =>
            row.id.startsWith('event_') &&
            (where.status === 'SPAM' ? row.status === 'SPAM' : row.status !== where.status.not) &&
            where.phone.in.includes(row.phone) &&
            row.comment?.endsWith(where.comment.endsWith) &&
            row.createdAt >= where.createdAt.gte,
        ).length;
      },
      async create({ data, select }) {
        const id = data.id ?? randomUUID();
        assert.equal(rows.has(id), false);
        const row = {
          ...data,
          id,
          serviceId: data.service?.connect.id ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        rows.set(id, row);
        return tx.lead.findUnique({ where: { id }, select });
      },
    },
  };
  const prisma = { ...tx, $transaction: (fn) => fn(tx) };
  const notifications = new NotificationsService();
  const ordinary = new LeadsService(prisma, notifications);
  const controller = new LeadsController(ordinary, new EventLeadsService(prisma, notifications));
  const pipe = new PublicLeadPipe();
  return {
    post,
    body,
    rows,
    jobs,
    controller,
    tx,
    prisma,
    submit: async (input, quickSubmission = false) =>
      controller.create(await pipe.transform(input), { quickSubmission }),
  };
}

test('Очередь сохраняет снимок события и ставит одно задание MAX на каждую новую запись', async () => {
  const f = fixture();
  const first = await f.submit(f.body);
  assert.deepEqual(Object.keys(first), ['id']);
  assert.deepEqual(await f.submit(f.body), first);
  assert.equal(f.rows.size, 1);
  const card = await f.controller.findOne(first.id);
  assert.equal(card.status, 'NEW');
  assert.equal(card.phone, '+70000000001');
  assert.equal(card.email, null);
  assert.equal(card.childName, null);
  assert.equal(card.consentVersion, POLICY_VERSION);
  assert.ok(card.consentedAt);
  assert.match(card.name, /Встреча/);
  assert.match(card.comment, /ID события: post-fixture/);
  assert.match(card.comment, /Когда: .*12:30.*МСК/);
  assert.match(card.comment, /Запрошено билетов: 1/);
  const other = await f.submit({ ...f.body, requestId: randomUUID(), ticketCount: 3 });
  assert.match((await f.controller.findOne(other.id)).comment, /Запрошено билетов: 3/);
  assert.deepEqual(
    f.jobs,
    [first, other].map(({ id }) => ({
      leadId: id,
      id,
      channel: 'MAX',
      kind: 'LEAD_CREATED_STAFF',
    })),
  );
});

test('Лимит учитывает новые заявки за скользящий час, повтор получает прежнюю квитанцию', async () => {
  const f = fixture();
  const submitNew = () => f.submit({ ...f.body, requestId: randomUUID(), phone: '80000000001' });
  const first = await f.submit(f.body);
  await submitNew();
  await submitNew();
  await assert.rejects(submitNew(), (e) => e.getStatus() === 429);
  assert.deepEqual(await f.submit({ ...f.body, phone: '8 (000) 000-00-01' }), first);
  const moscow = f.body.eventStartsAt.replace('09:30:00.000Z', '12:30:00+03:00');
  assert.deepEqual(
    await f.submit({ ...f.body, phone: '70000000001', eventStartsAt: moscow }),
    first,
  );
  await assert.rejects(
    f.submit({ ...f.body, requestId: randomUUID(), phone: '70000000001' }),
    (e) => e.getStatus() === 429,
  );
  assert.equal(f.jobs.length, 3);
  assert.equal(f.rows.size, 3);
  const oldest = f.rows.get(first.id);
  oldest.createdAt = new Date(Date.now() - 59 * 60000);
  await assert.rejects(submitNew(), (e) => e.getStatus() === 429);
  oldest.createdAt = new Date(Date.now() - 61 * 60000);
  await submitNew();
  assert.equal(f.rows.size, 4);
});

test('Спам не расходует квоту владельца телефона, включая запись на мероприятие', async () => {
  const f = fixture();
  const ordinary = {
    name: 'Тест',
    email: 'qa@example.invalid',
    consent: true,
    phone: '+79990000001',
  };
  const event = { ...f.body, phone: '9990000001' };
  for (let i = 0; i < 3; i++) {
    await f.submit({ ...ordinary, website: 'trap', comment: String(i) });
    await f.submit({ ...event, website: 'trap', requestId: randomUUID() });
  }
  assert.equal(f.jobs.length, 0);
  await f.submit(ordinary);
  const saved = await f.submit(event);
  assert.deepEqual(await f.submit({ ...event, phone: ordinary.phone }), saved);
  assert.equal(f.jobs.length, 4);
});

test('Старая квитанция без плюса сохраняется и учитывается в лимите', async () => {
  const f = fixture();
  const { requestId, postId, eventStartsAt } = f.body;
  const phone = '70000000001';
  const digest = createHash('sha256')
    .update(JSON.stringify([requestId, postId, eventStartsAt, phone, 1]))
    .digest('hex');
  const id = 'event_' + digest;
  f.rows.set(id, { id, phone, comment: '\nID события: ' + postId, createdAt: new Date() });
  assert.deepEqual(await f.submit(f.body), { id });
  assert.equal(f.jobs.length, 0);
  const submit = () => f.submit({ ...f.body, requestId: randomUUID() });
  await submit();
  await submit();
  await assert.rejects(submit(), (e) => e.getStatus() === 429);
});

test('Ошибки записи доходят до вызывающего кода, тот же запрос можно повторить', async () => {
  const f = fixture();
  const create = f.tx.lead.create;
  f.tx.lead.create = async () => {
    throw new Error('Тестовый сбой записи');
  };
  await assert.rejects(f.submit(f.body), /Тестовый сбой записи/);
  assert.equal(f.rows.size, 0);
  f.tx.lead.create = create;
  await f.submit(f.body);
  assert.equal(f.rows.size, 1);
});

test('Невалидные данные, лишние поля и недоступное событие отклоняются до сохранения', async () => {
  const f = fixture();
  for (const fields of [
    { phone: '12' },
    { phone: 'буквы00000000' },
    { phone: '+1234567890123456' },
    { consent: false },
    { consent: 'true' },
    { ticketCount: 0 },
    { ticketCount: 1.5 },
    { ticketCount: null },
    { email: 'test@example.invalid' },
    { name: 'Имя' },
    { comment: 'Подмена' },
    { serviceId: 'lesson' },
    { requestId: 'ошибка' },
  ]) {
    await assert.rejects(f.submit({ ...f.body, ...fields }), (e) => e.getStatus() === 400);
  }
  await assert.rejects(f.submit({ ...f.body, postId: 'unknown' }), (e) => e.getStatus() === 404);
  for (const change of [
    { isPublished: false },
    { publishedAt: new Date(Date.now() + 86400000) },
    { eventStartsAt: null },
    { eventStartsAt: new Date(0) },
    { eventStartsAt: new Date(Date.now() + 3600000) },
    { registrationUrl: 'https://example.invalid/register' },
    { registrationLabel: null },
  ]) {
    const current = fixture();
    Object.assign(current.post, change);
    await assert.rejects(current.submit(current.body), (e) => [404, 409].includes(e.getStatus()));
    assert.equal(current.rows.size, 0);
    assert.equal(current.jobs.length, 0);
  }
  assert.equal(f.rows.size, 0);
  assert.equal(f.jobs.length, 0);
});

test('Быстрое заполнение разрешено, повтор не создаёт уведомлений, лимит учитывает формат номера', async () => {
  const f = fixture();
  const input = { name: 'Тест', email: 'test@example.invalid', phone: f.body.phone, consent: true };
  const first = await f.submit(input, true);
  assert.equal(f.rows.get(first.id).status, 'NEW');
  assert.deepEqual(await f.submit({ ...input, phone: '80000000001' }), first);
  assert.equal(f.jobs.length, 3);
  await f.submit({ ...input, serviceId: 'lesson' });
  await f.submit({ ...input, comment: 'Другой ребёнок' });
  await assert.rejects(f.submit({ ...input, comment: 'Четвёртая' }), (e) => e.getStatus() === 429);
  assert.equal(f.rows.size, 3);
});

test('Ловушка и сочетание рекламных признаков дают Спам без уведомлений', async () => {
  const f = fixture();
  const event = await f.submit({ ...f.body, website: 'example.org' });
  const ordinary = await f.submit({
    name: 'Тест',
    email: 'test@example.invalid',
    phone: f.body.phone,
    consent: true,
    comment: 'Продвижение сайтов https://example.invalid',
  });
  for (const receipt of [event, ordinary]) {
    assert.deepEqual(Object.keys(receipt), ['id']);
    assert.equal(f.rows.get(receipt.id).status, 'SPAM');
  }
  assert.equal(f.jobs.length, 0);
});

test('Заявка на занятие по-прежнему требует имя и email, связывается с услугой и создаёт уведомления', async () => {
  const f = fixture();
  const lesson = {
    name: ' Тест ',
    phone: f.body.phone,
    email: 'Test@example.invalid',
    serviceId: 'lesson',
    consent: true,
  };
  await assert.rejects(f.submit({ ...lesson, email: undefined }), (e) => e.getStatus() === 400);
  await assert.rejects(f.submit({ ...lesson, name: undefined }), (e) => e.getStatus() === 400);
  for (const fields of [{ name: '  \t ' }, { phone: '' }]) {
    await assert.rejects(f.submit({ ...lesson, ...fields }), (e) => e.getStatus() === 400);
  }
  assert.equal(f.jobs.length, 0);
  const receipt = await f.submit(lesson);
  assert.deepEqual(Object.keys(receipt), ['id']);
  const lead = f.rows.get(receipt.id);
  assert.equal(lead.name, 'Тест');
  assert.equal(lead.serviceId, 'lesson');
  assert.deepEqual(f.jobs, [
    { id: lead.id, leadId: lead.id, channel: 'MAX', kind: 'LEAD_CREATED_STAFF' },
    { leadId: lead.id, channel: 'EMAIL', kind: 'LEAD_CREATED_STAFF' },
    {
      leadId: lead.id,
      channel: 'EMAIL',
      kind: 'LEAD_CREATED_PARENT',
      recipient: 'test@example.invalid',
    },
  ]);
});

test('Форма через HTTP ставит задание с контактами, старые задания сохраняют прежний текст MAX', async (t) => {
  const f = fixture();
  class TestModule {}
  Module({
    controllers: [LeadsController],
    providers: [
      LeadsService,
      EventLeadsService,
      NotificationsService,
      PublicLeadPipe,
      LeadGuard,
      LeadProtection,
      { provide: PrismaService, useValue: f.prisma },
    ],
  })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  const url = (await app.getUrl()) + '/api/leads';
  const { token } = await (await fetch(url + '/token', { method: 'POST' })).json();
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Lead-Token': token },
    body: JSON.stringify({
      name: ' Тест\r\n& <пример> "А" ',
      phone: f.body.phone,
      email: 'test@example.invalid',
      childName: 'Ребёнок',
      comment: 'Для администратора',
      consent: true,
      website: '',
    }),
  });
  assert.equal(response.status, 201);
  const ordinary = await response.json();
  assert.deepEqual(Object.keys(ordinary), ['id']);
  f.post.title = 'Ёлочка «Лес»\r\n& <сказка> "зима"';
  const event = await f.submit(f.body);

  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url, options });
    return new Response(null, { status: 200 });
  });
  const config = {
    get: (name) =>
      ({
        'notifications.maxChatId': 'test-chat',
        'notifications.maxBotToken': 'test-token',
      })[name],
  };
  const processor = new NotificationsProcessor({}, config);
  const jobs = f.jobs.filter((item) => item.channel === 'MAX');
  for (const job of jobs) {
    const lead = f.rows.get(job.leadId);
    await processor.send({ ...job, lead });
    await processor.send({ ...job, id: 'legacy-job', lead });
  }
  assert.deepEqual(
    requests.map(({ options }) => JSON.parse(options.body)),
    [
      {
        text: `Новая заявка с сайта\nИмя: Тест & <пример> "А"\nТелефон для связи: ${f.body.phone}\nID заявки: ${ordinary.id}`,
      },
      {
        text: `Новая заявка с сайта\nID заявки: ${ordinary.id}\nПодробности в разделе заявок админки.`,
      },
      {
        text: `Мероприятие: Ёлочка «Лес» & <сказка> "зима"\nТелефон для связи: +70000000001\nID заявки: ${event.id}`,
      },
      {
        text: `Новая запись на событие\nID заявки: ${event.id}\nПодробности в разделе заявок админки.`,
      },
    ],
  );
  for (const { url, options } of requests) {
    assert.equal(url.href, 'https://platform-api2.max.ru/messages?chat_id=test-chat');
    assert.equal(options.method, 'POST');
  }
});

test('После ошибки MAX обработчик повторяет тот же текст и отмечает доставку', async (t) => {
  const f = fixture();
  const { id } = await f.submit({
    name: 'Тестовый клиент',
    email: 'qa@example.invalid',
    phone: f.body.phone,
    consent: true,
  });
  const job = { ...f.jobs[0], lead: f.rows.get(id), attempts: 1 };
  const bodies = [];
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    bodies.push(options.body);
    return new Response(null, { status: bodies.length === 1 ? 503 : 200 });
  });
  const transitions = [];
  const processor = new NotificationsProcessor(
    {
      notificationJob: {
        findUnique: async () => job,
        updateMany: async ({ where, data }) => {
          assert.equal(where.id, id);
          assert.equal(where.status, 'PROCESSING');
          transitions.push(data);
          return { count: 1 };
        },
      },
    },
    { get: () => 'test-only' },
  );
  t.mock.method(processor.logger, 'error', () => {});
  await processor.processJob({ id, lockedAt: new Date() });
  assert.equal(transitions[0].status, 'PENDING');
  assert.match(transitions[0].lastError, /503/);
  assert.ok(transitions[0].nextAttemptAt > new Date());
  job.attempts++;
  await processor.processJob({ id, lockedAt: new Date() });
  assert.equal(transitions[1].status, 'SENT');
  assert.deepEqual(bodies, [bodies[0], bodies[0]]);
  assert.match(JSON.parse(bodies[0]).text, /Имя: Тестовый клиент/);
});
