const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');

function chromiumDriver() {
  for (const pkg of ['playwright', '@playwright/test', 'playwright-core']) {
    try {
      return require(require.resolve(pkg)).chromium;
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error(
    'Локальный Playwright недоступен. Нужен уже установленный playwright, @playwright/test или playwright-core, доступный через Node.',
  );
}

function registrationViewport() {
  const value = process.env.EVENT_REGISTRATION_VIEWPORT ?? '390x844';
  const match = /^([1-9]\d*)x([1-9]\d*)$/.exec(value);
  assert.ok(match, 'Укажите EVENT_REGISTRATION_VIEWPORT в формате 390x844 или 1280x800');
  return { width: Number(match[1]), height: Number(match[2]) };
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

async function close(server) {
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
}

test('Запись через общую страницу новости', { timeout: 180000 }, async (t) => {
  const viewport = registrationViewport();
  const chromium = chromiumDriver();
  const browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  t.after(() => browser.close());
  const start = new Date(Date.now() + 86400000 * 10);
  start.setUTCHours(9, 30, 0, 0);
  const base = {
    id: 'fixture-event',
    slug: 'fixture-event',
    title: 'Тестовая встреча',
    eventStartsAt: start.toISOString(),
    eventEndsAt: null,
    registrationLabel: '8 (000) 000-00-00',
    registrationUrl: 'https://vk.com/wall-1_2',
    coverUrl: null,
    gallery: [],
    contentHtml: '<p>В тексте упомянут дополнительный сеанс в 17:00.</p>',
    priceLabel: 'от 500 ₽',
    ageLabel: null,
    excerpt: null,
    isPublished: true,
    publishedAt: new Date(0).toISOString(),
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };
  const posts = {
    'fixture-event': base,
    'fixture-web': {
      ...base,
      registrationLabel: 'Внешняя запись',
      registrationUrl: 'https://example.invalid/register',
    },
    'fixture-news': {
      ...base,
      coverUrl: 'https://example.invalid/cover.webp',
      eventStartsAt: null,
      registrationLabel: null,
      registrationUrl: null,
    },
    'fixture-vk': { ...base, registrationLabel: null },
  };
  const api = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const slug = pathname.split('/').pop();
    const data = pathname.startsWith('/api/posts/')
      ? posts[slug]
      : pathname.includes('settings')
        ? {
            phone: null,
            email: null,
            address: null,
            workingHours: null,
            vkUrl: null,
            telegramUrl: null,
            whatsappUrl: null,
            legalName: null,
            inn: null,
            privacyPolicyUrl: null,
            cookiePolicyUrl: null,
          }
        : { items: [], total: 0, page: 1, pageSize: 20 };
    res.writeHead(data ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data ?? {}));
  });
  const apiOrigin = `http://127.0.0.1:${await listen(api)}`;
  t.after(() => close(api));
  const portProbe = http.createServer();
  const port = await listen(portProbe);
  await close(portProbe);
  const origin = `http://127.0.0.1:${port}`;
  const next = spawn(
    process.execPath,
    [
      require.resolve('next/dist/bin/next'),
      'dev',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    {
      cwd: path.resolve(__dirname, '..'),
      stdio: 'inherit',
      env: {
        ...process.env,
        API_URL: `${apiOrigin}/api`,
        NEXT_PUBLIC_API_URL: `${apiOrigin}/api`,
        NEXT_TELEMETRY_DISABLED: '1',
      },
    },
  );
  t.after(async () => {
    if (next.exitCode !== null || next.signalCode !== null) return;
    if (process.platform === 'win32') {
      const killer = spawn('taskkill', ['/PID', String(next.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore',
      });
      await once(killer, 'exit');
    } else {
      const stopped = once(next, 'exit');
      next.kill('SIGTERM');
      await stopped;
    }
  });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (next.exitCode !== null) throw new Error(`Next завершился с кодом ${next.exitCode}`);
    try {
      const response = await fetch(`${origin}/news/fixture-event`);
      assert.equal(response.status, 200, 'Страница фикстуры должна открываться');
      ready = true;
      break;
    } catch (error) {
      if (error.cause?.code !== 'ECONNREFUSED') throw error;
    }
    await delay(250);
  }
  assert.ok(ready, 'Локальный Next не запустился');
  const isMobile = viewport.width < 768;
  const page = await browser.newPage({ viewport, isMobile, hasTouch: isMobile });
  const requests = [];
  const successResponse = Promise.withResolvers();
  const headers = {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Lead-Token',
  };
  let issued = 0;
  let expired = false;
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === apiOrigin && url.pathname === '/api/leads/token') {
      return route.fulfill({ status: 201, headers, json: { token: 'fixture-token-' + ++issued } });
    }
    if (url.origin === apiOrigin && url.pathname === '/api/leads') {
      if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      assert.equal(route.request().headers()['x-lead-token'], 'fixture-token-' + issued);
      if (!expired) {
        expired = true;
        return route.fulfill({
          status: 403,
          headers,
          json: { statusCode: 403, error: 'Forbidden', message: 'Форма устарела' },
        });
      }
      assert.ok(issued > 1);
      requests.push(route.request().postDataJSON());
      const first = requests.length === 1;
      if (first) await delay(200);
      else await successResponse.promise;
      return route.fulfill({
        status: first ? 503 : 201,
        headers,
        contentType: 'application/json',
        body: JSON.stringify(
          first
            ? { statusCode: 503, error: 'Ошибка', message: 'Повторите отправку' }
            : { id: 'saved-fixture' },
        ),
      });
    }
    if ([origin, apiOrigin].includes(url.origin)) return route.continue();
    return route.abort();
  });
  await page.goto(`${origin}/news/fixture-event`);
  const dialogs = page.getByRole('dialog');
  const form = page.getByRole('form', { name: 'Заявка на событие' });
  const toggle = page.getByRole('button', { name: 'Записаться', exact: true });
  const status = page.locator('#event-registration-panel').getByRole('status');
  assert.equal(await dialogs.count(), 0);
  await toggle.click();
  await form.waitFor();
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(
    await page.getByRole('link', { name: 'Позвонить', exact: true }).getAttribute('href'),
    'tel:+70000000000',
  );
  assert.equal(
    await page.getByRole('link', { name: 'Анонс во ВКонтакте' }).first().getAttribute('href'),
    base.registrationUrl,
  );
  const when = await form.locator('time').innerText();
  assert.match(when, /12:30/);
  assert.doesNotMatch(await form.innerText(), /итого|итоговая|500|₽|17:00|тариф|сеанс/i);
  assert.equal(await form.locator('select, input[type=email]').count(), 0);
  assert.equal(await form.getByRole('link').getAttribute('href'), '/privacy');
  assert.ok(
    await page.evaluate(
      () => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth,
    ),
  );
  const phone = form.getByLabel('Телефон');
  const tickets = form.getByLabel('Количество билетов');
  assert.equal(await tickets.inputValue(), '1');
  await tickets.fill('2');
  await phone.fill('123');
  await form.getByRole('checkbox').check();
  await form.getByRole('button').click();
  assert.equal(await phone.evaluate((input) => input.validity.patternMismatch), true);
  assert.equal(requests.length, 0);
  assert.equal(await dialogs.count(), 0);
  await phone.fill('+7 (000) 000-00-01');
  await form.evaluate((node) => {
    node.requestSubmit();
    node.requestSubmit();
  });
  await form.getByRole('alert').waitFor();
  assert.equal(requests.length, 1);
  assert.equal(await dialogs.count(), 0);
  assert.equal(await status.count(), 0);
  assert.equal(await phone.inputValue(), '+7 (000) 000-00-01');
  assert.equal(await tickets.inputValue(), '2');
  assert.equal(await page.getByText('Заявка отправлена', { exact: true }).count(), 0);
  assert.equal(await page.getByText('Администратор позвонит и подтвердит запись.').count(), 0);
  try {
    await form.getByRole('button').click();
    await form.getByRole('button', { name: 'Отправляем…' }).waitFor();
    assert.equal(await form.getAttribute('aria-busy'), 'true');
    assert.equal(await dialogs.count(), 0);
    assert.equal(await status.count(), 0);
  } finally {
    successResponse.resolve();
  }
  const dialog = page.getByRole('dialog', { name: 'Заявка отправлена', exact: true });
  await dialog.waitFor();
  assert.equal(await dialog.evaluate((node) => node.matches(':modal')), true);
  await dialog.getByRole('heading', { name: 'Заявка отправлена', exact: true }).waitFor();
  await dialog.getByText(base.title, { exact: true }).waitFor();
  const eventTime = dialog.locator('time');
  assert.equal(await eventTime.getAttribute('datetime'), base.eventStartsAt);
  assert.equal(await eventTime.innerText(), when);
  assert.match(await dialog.innerText(), /\(МСК\)/);
  const reservationNotice = 'Место ещё не забронировано.';
  const callbackNotice = 'Администратор позвонит и подтвердит запись.';
  await dialog.getByText(reservationNotice, { exact: true }).waitFor();
  assert.ok((await dialog.innerText()).includes(callbackNotice));
  const description = await dialog.evaluate((node) =>
    (node.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .map((id) => globalThis.document.getElementById(id)?.innerText ?? '')
      .join(' '),
  );
  for (const text of [base.title, when, reservationNotice, callbackNotice]) {
    assert.ok(description.includes(text), `В описании окна отсутствует «${text}»`);
  }
  const acknowledge = dialog.getByRole('button', { name: 'Понятно', exact: true });
  assert.equal(await dialog.getByRole('button').count(), 1);
  assert.ok(await acknowledge.evaluate((node) => node === node.ownerDocument.activeElement));
  const box = await dialog.boundingBox();
  assert.ok(box);
  assert.ok(box.x > 1 && box.y >= 0);
  assert.ok(box.x + box.width <= viewport.width && box.y + box.height <= viewport.height);
  assert.ok(Math.abs(box.x + box.width / 2 - viewport.width / 2) <= 1);
  assert.ok(Math.abs(box.y + box.height / 2 - viewport.height / 2) <= 1);
  assert.ok(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth));
  if (isMobile) await page.touchscreen.tap(1, viewport.height / 2);
  else await page.mouse.click(1, viewport.height / 2);
  assert.ok(await dialog.isVisible());
  await acknowledge.click();
  await dialog.waitFor({ state: 'hidden' });
  await status.waitFor();
  await status.locator('css=:scope:focus').waitFor();
  await status.getByText('Заявка отправлена', { exact: true }).waitFor();
  const confirmation = await status.innerText();
  assert.ok(confirmation.includes(reservationNotice));
  assert.ok(confirmation.includes(callbackNotice));
  await toggle.click();
  await status.waitFor({ state: 'hidden' });
  await toggle.click();
  await status.waitFor();
  assert.equal(await dialogs.count(), 0);
  assert.equal(await form.count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Отправить заявку' }).count(), 0);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0], requests[1]);
  assert.deepEqual(Object.keys(requests[0]).sort(), [
    'consent',
    'eventStartsAt',
    'phone',
    'postId',
    'requestId',
    'ticketCount',
    'website',
  ]);
  assert.equal(requests[0].postId, base.id);
  assert.equal(requests[0].eventStartsAt, base.eventStartsAt);
  assert.equal(requests[0].ticketCount, 2);
  for (const [slug, href] of [
    ['fixture-web', 'https://example.invalid/register'],
    ['fixture-vk', base.registrationUrl],
    ['fixture-news', '/#lead'],
  ]) {
    await page.goto(`${origin}/news/${slug}`);
    if (slug === 'fixture-news') {
      assert.equal(
        await page.locator('main img').first().getAttribute('src'),
        posts[slug].coverUrl,
      );
    }
    assert.equal(await toggle.count(), 0);
    await page.locator(`main a[href="${href}"]`).first().waitFor();
  }
  assert.equal(requests.length, 2);
});
