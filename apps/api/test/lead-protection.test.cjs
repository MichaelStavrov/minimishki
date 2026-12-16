const test = require('node:test');
const assert = require('node:assert/strict');
const { Module, ValidationPipe } = require('@nestjs/common');
const { NestFactory } = require('@nestjs/core');
const { LeadsController } = require('../dist/modules/leads/leads.controller');
const { LeadsService } = require('../dist/modules/leads/leads.service');
const { EventLeadsService } = require('../dist/modules/leads/event-leads.service');
const { PublicLeadPipe } = require('../dist/modules/leads/dto/event-lead.dto');
const { LeadProtection, LeadGuard, isSpam } = require('../dist/modules/leads/lead-protection');

test('HTTP: токен обязателен, повтор блокируется, пользователь не может выбрать статус', async (t) => {
  const saved = [];
  class TestModule {}
  Module({
    controllers: [LeadsController],
    providers: [
      LeadProtection,
      LeadGuard,
      PublicLeadPipe,
      {
        provide: LeadsService,
        useValue: {
          create: (dto, spam) => {
            saved.push({ dto, spam });
            return { id: 'receipt' };
          },
        },
      },
      { provide: EventLeadsService, useValue: {} },
    ],
  })(TestModule);
  const app = await NestFactory.create(TestModule, { logger: false, abortOnError: false });
  t.after(() => app.close());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  await app.listen(0, '127.0.0.1');
  const url = (await app.getUrl()) + '/leads';
  const post = (token) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lead-Token': token },
      body: JSON.stringify({
        name: 'Анна',
        phone: '+70000000001',
        email: 'qa@example.invalid',
        consent: true,
        status: 'NEW',
        website: 'spam',
      }),
    });
  const expired = await post('');
  assert.equal(expired.status, 403);
  assert.equal((await expired.json()).error, 'Forbidden');
  const { token } = await (await fetch(url + '/token', { method: 'POST' })).json();
  const response = await post(token);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { id: 'receipt' });
  assert.equal((await post(token)).status, 403);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].spam, true);
  assert.equal(saved[0].dto.status, undefined);
  await post('');
  await post('');
  const blocked = await post('');
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error, 'Too Many Requests');
});

test('Восстановление из спама возвращает заявку в обычную очередь с записью в истории', async () => {
  const row = { id: 'lead', status: 'SPAM' };
  const history = [];
  const matches = ({ where }) =>
    typeof where.status === 'string'
      ? where.status === row.status
      : where.status.not !== row.status;
  const db = {
    $transaction: (fn) => (Array.isArray(fn) ? Promise.all(fn) : fn(db)),
    lead: {
      findMany: async (query) => (matches(query) ? [row] : []),
      count: async (query) => Number(matches(query)),
      findUnique: async () => ({ ...row }),
      update: async ({ data }) => Object.assign(row, data),
    },
    leadStatusChange: { create: async ({ data }) => history.push(data) },
  };
  const service = new LeadsService(db, {});
  const filters = { page: 1, pageSize: 10 };
  assert.equal((await service.findAll(filters)).total, 0);
  assert.equal((await service.findAll({ ...filters, status: 'SPAM' })).total, 1);
  await service.updateStatus(row.id, { status: 'NEW' }, { sub: 'manager' });
  assert.equal((await service.findAll(filters)).total, 1);
  assert.deepEqual(history, [
    { leadId: 'lead', managerId: 'manager', fromStatus: 'SPAM', toStatus: 'NEW' },
  ]);
});

function setup(t) {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 });
  const protection = new LeadProtection();
  t.after(() => protection.onModuleDestroy());
  return protection;
}

test('Проверка токена на сервере до обработки тела, привязка к IP и одноразовость', (t) => {
  const protection = setup(t);
  const guard = new LeadGuard(protection);
  const { token } = protection.issue('a');
  const req = { ip: 'a', get: (name) => (name === 'X-Lead-Token' ? token : undefined) };
  const context = { switchToHttp: () => ({ getRequest: () => req }) };
  assert.throws(
    () => protection.consume('b', token),
    (e) => e.getStatus() === 403,
  );
  assert.throws(
    () => protection.consume('a', undefined),
    (e) => e.getStatus() === 403,
  );
  assert.equal(guard.canActivate(context), true);
  assert.equal(req.quickSubmission, true);
  assert.throws(
    () => guard.canActivate(context),
    (e) => e.getStatus() === 403,
  );
  const expired = protection.issue('a');
  t.mock.timers.tick(1800000);
  assert.throws(
    () => protection.consume('a', expired.token),
    (e) => e.getStatus() === 403,
  );
});

test('Скользящие лимиты IP за минуту и час не влияют на другой IP', (t) => {
  const protection = setup(t);
  const submit = (ip) => protection.consume(ip, protection.issue(ip).token);
  for (let block = 0; block < 4; block++) {
    for (let i = 0; i < 5; i++) submit('a');
    assert.throws(
      () => submit('a'),
      (e) => e.getStatus() === 429,
    );
    t.mock.timers.tick(60001);
  }
  assert.throws(
    () => submit('a'),
    (e) => e.getStatus() === 429,
  );
  submit('b');
  t.mock.timers.tick(3600000);
  submit('a');
});

test('Скорость без других признаков не ведёт к спаму', () => {
  assert.equal(isSpam({ name: 'Анна' }, true), false);
  assert.equal(isSpam({ name: 'Анна', comment: 'https://example.org' }, false), false);
  assert.equal(isSpam({ name: 'Анна', comment: 'https://www.example.org' }, false), false);
  assert.equal(isSpam({ name: 'Анна', comment: 'https://example.org' }, true), true);
});
