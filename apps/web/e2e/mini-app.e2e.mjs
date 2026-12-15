/**
 * End-to-end smoke test of the Mini App against a REAL running API + MongoDB.
 *
 * Telegram is simulated: window.Telegram.WebApp is injected with initData that is
 * signed by apps/api/scripts/generate-init-data.js using the API's own (local, fake)
 * bot token, so the backend verifies it exactly like production.
 *
 * Prereqs: API on :4000 (replica set Mongo, categories seeded, RATE_LIMIT_ENABLED=false),
 *          `npm run build && npm run preview` in apps/web (port 4173).
 * Run:     node e2e/mini-app.e2e.mjs [screenshotDir]
 */
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const BASE = process.env.E2E_BASE_URL ?? 'http://localhost:4173';
const API_DIR = fileURLToPath(new URL('../../api/', import.meta.url));
const SHOTS = path.resolve(process.argv[2] ?? 'e2e-screenshots');
mkdirSync(SHOTS, { recursive: true });

const ADMIN_ID = 100000001; // must be in the API's ADMIN_TELEGRAM_IDS
const run = Date.now().toString(36);

function initDataFor(id, firstName, lang = 'uz') {
  return execFileSync('node', ['--env-file-if-exists=.env', 'scripts/generate-init-data.js', '--id', String(id), '--first-name', firstName, '--language-code', lang], {
    cwd: API_DIR,
    encoding: 'utf8',
  }).trim();
}

const browser = await chromium.launch();

async function persona(id, name, lang = 'uz', { startParam } = {}) {
  const initData = initDataFor(id, name, lang);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: lang });
  // The real SDK is not reachable in CI; stub it and provide a minimal WebApp object.
  await context.route('https://telegram.org/**', (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  await context.addInitScript(
    ({ initData, lang, startParam }) => {
      const noop = () => {};
      window.Telegram = {
        WebApp: {
          initData,
          initDataUnsafe: { user: { language_code: lang }, ...(startParam && { start_param: startParam }) },
          version: '7.10',
          isVersionAtLeast: () => true,
          ready: noop,
          expand: noop,
          setHeaderColor: noop,
          showConfirm: (_message, callback) => callback(true),
          BackButton: { show: noop, hide: noop, onClick: noop, offClick: noop },
          HapticFeedback: { impactOccurred: noop, notificationOccurred: noop },
        },
      };
    },
    { initData, lang, startParam },
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => msg.type() === 'error' && !/Failed to load resource/.test(msg.text()) && errors.push(msg.text()));
  return { page, context, errors };
}

const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
const go = (page, hash) => page.goto(`${BASE}/#${hash}`);
const step = (label) => console.log(`✔ ${label}`);

try {
  // ------------------------------------------------------------ no Telegram
  {
    const context = await browser.newContext();
    await context.route('https://telegram.org/**', (route) => route.fulfill({ status: 200, body: '' }));
    const page = await context.newPage();
    await page.goto(BASE);
    await page.getByText('Ilovani Telegram orqali oching').waitFor();
    await context.close();
    step('without initData the app asks to open it in Telegram');
  }

  // ------------------------------------------------------------ seller creates a store
  const seller = await persona(200000000 + (Date.now() % 1_000_000), 'Sardor');
  const storeName = `Gullar olami ${run}`;
  await go(seller.page, '/profile');
  await seller.page.getByRole('link', { name: /Sotuvchi kabineti/ }).click();
  await seller.page.getByRole('link', { name: /Do'kon ochish/ }).first().click();
  await seller.page.getByLabel("Do'kon nomi").fill(storeName);
  await seller.page.getByLabel(/^Tavsif/).fill("Toshkentdagi eng yangi gullar. Buyurtma bo'yicha guldastalar.");
  await seller.page.getByLabel('Telefon', { exact: true }).fill('+998901112233');
  await seller.page.locator('fieldset').nth(1).getByRole('button').first().click();
  await seller.page.getByLabel('Shahar', { exact: true }).fill('Toshkent');
  await seller.page.getByLabel(/^Ko'cha, uy/).fill('Amir Temur 15');
  await seller.page.getByLabel("Yetkazib berish narxi (so'm)").fill('15000');
  await seller.page.getByLabel(/^Bepul yetkazish summasi/).fill('500000');
  await shot(seller.page, '01-seller-store-form');
  await seller.page.getByRole('button', { name: "Do'konni yaratish" }).click();
  await seller.page.getByText('Tekshiruvda').first().waitFor();
  await shot(seller.page, '02-seller-store-pending');
  const storeId = seller.page.url().split('/seller/stores/')[1];
  assert.match(storeId, /^[a-f0-9]{24}$/);
  step(`seller created store ${storeId} (pending)`);

  // ------------------------------------------------------------ non-admin cannot see admin data
  await go(seller.page, '/admin');
  await seller.page.getByText("Bu bo'limga kirish huquqingiz yo'q").waitFor();
  step('non-admin is refused on /admin');

  // ------------------------------------------------------------ admin approves
  const admin = await persona(ADMIN_ID, 'Admin');
  await go(admin.page, '/admin');
  const card = admin.page.locator('.admin-store', { hasText: storeName });
  await card.waitFor();
  await shot(admin.page, '03-admin-pending-stores');
  await card.getByRole('button', { name: 'Tasdiqlash' }).click();
  await card.waitFor({ state: 'detached' });
  step('admin approved the store');

  // ------------------------------------------------------------ seller adds a product with an image
  await go(seller.page, `/seller/stores/${storeId}`);
  await seller.page.getByText('Faol').first().waitFor();
  await seller.page.getByRole('link', { name: /Mahsulot qo'shish/ }).click();
  await seller.page.getByLabel('Nomi', { exact: true }).fill('Qizil atirgullar guldastasi');
  await seller.page.getByLabel('Kategoriya').selectOption({ index: 1 });
  await seller.page.getByLabel("Narx (so'm)", { exact: true }).fill('180000');
  await seller.page.getByLabel(/^Eski narx/).fill('220000');
  await seller.page.getByLabel('Ombordagi soni').fill('5');
  await seller.page.getByLabel('Holati').selectOption('active');
  await seller.page.getByRole('button', { name: 'Saqlash' }).click();
  await seller.page.waitForURL(/\/seller\/products\/[a-f0-9]{24}$/);
  const productId = seller.page.url().split('/seller/products/')[1];

  const imagePage = await seller.context.newPage();
  await imagePage.setViewportSize({ width: 600, height: 600 });
  await imagePage.setContent(
    '<div style="width:600px;height:600px;display:flex;align-items:center;justify-content:center;font-size:260px;background:linear-gradient(135deg,#ffdde1,#ee9ca7)">🌹</div>',
  );
  const png = await imagePage.screenshot({ type: 'png' });
  await imagePage.close();
  await seller.page.locator('input[type=file]').setInputFiles({ name: 'rose.png', mimeType: 'image/png', buffer: png });
  await seller.page.locator('.image-tile img').first().waitFor();
  await shot(seller.page, '04-seller-product-form');
  step(`seller created product ${productId} and uploaded an image`);

  // ------------------------------------------------------------ customer browses, adds to cart, checks out
  const customer = await persona(300000000 + (Date.now() % 1_000_000), 'Dilnoza');
  await go(customer.page, '/');
  await customer.page.getByText(storeName).first().waitFor();
  await shot(customer.page, '05-customer-home');
  await go(customer.page, `/products/${productId}`);
  await customer.page.getByText('Qizil atirgullar guldastasi').first().waitFor();
  await shot(customer.page, '06-customer-product');
  await customer.page.getByRole('button', { name: "Savatga qo'shish" }).click();
  await customer.page.locator('.tab-badge', { hasText: '1' }).waitFor();
  await go(customer.page, '/cart');
  await customer.page.getByRole('button', { name: '+' }).or(customer.page.getByRole('button', { name: /oshirish|increase/i })).first().click();
  await customer.page.locator('.tab-badge', { hasText: '2' }).waitFor();
  await shot(customer.page, '07-customer-cart');
  await customer.page.getByRole('link', { name: 'Rasmiylashtirish' }).or(customer.page.getByRole('button', { name: 'Rasmiylashtirish' })).first().click();
  await customer.page.getByLabel('Shahar', { exact: true }).fill('Toshkent');
  await customer.page.getByLabel(/^Ko'cha, uy/).fill('Navoiy 7, 12-xonadon');
  await customer.page.getByLabel('Telefon raqam').fill('+998935554433');
  await shot(customer.page, '08-customer-checkout');
  await customer.page.getByRole('button', { name: 'Buyurtma berish' }).click();
  await customer.page.waitForURL(/\/orders\/[a-f0-9]{24}$/);
  await customer.page.getByText(/SVD-\d{6}-/).first().waitFor();
  const orderText = await customer.page.locator('body').innerText();
  assert.match(orderText, /375 000 so'm/, 'total = 2 x 180 000 + 15 000 delivery');
  await shot(customer.page, '09-customer-order-placed');
  const orderId = customer.page.url().split('/orders/')[1];
  step(`customer placed order ${orderId} (total 375 000 so'm, server-calculated)`);

  // ------------------------------------------------------------ customer cannot open the seller view of the order
  const forbidden = await customer.page.evaluate(
    async ({ orderId }) => (await fetch(`/api/v1/seller/orders/${orderId}`, { headers: { Authorization: `tma ${window.Telegram.WebApp.initData}` } })).status,
    { orderId },
  );
  assert.ok([403, 404].includes(forbidden), `seller endpoint must refuse the customer, got ${forbidden}`);
  step(`seller order endpoint refuses the customer (${forbidden})`);

  // ------------------------------------------------------------ seller processes the order
  await go(seller.page, `/seller/stores/${storeId}?tab=orders`);
  await seller.page.locator('.order-row').first().click();
  for (const action of ['Tasdiqlash', 'Tayyorlashni boshlash', "Yo'lga chiqdi"]) {
    await seller.page.getByRole('button', { name: action }).click();
    await seller.page.getByRole('button', { name: action }).waitFor({ state: 'detached' });
  }
  await shot(seller.page, '10-seller-order-delivering');
  await seller.page.getByRole('button', { name: 'Topshirildi' }).click();
  await seller.page.getByRole('button', { name: 'Topshirildi' }).waitFor({ state: 'detached' });
  step('seller moved the order pending → confirmed → preparing → delivering → completed');

  // ------------------------------------------------------------ customer sees completed order; stock decreased
  await customer.page.reload();
  await customer.page.getByText('Yakunlandi').first().waitFor();
  await shot(customer.page, '11-customer-order-completed');
  await go(customer.page, `/products/${productId}`);
  await customer.page.getByText('Mavjud: 3 dona').waitFor();
  step('customer sees "completed"; stock went 5 → 3');

  // ------------------------------------------------------------ Russian UI
  const ruCustomer = await persona(400000000 + (Date.now() % 1_000_000), 'Ольга', 'ru');
  await go(ruCustomer.page, `/products/${productId}`);
  await ruCustomer.page.getByRole('button', { name: 'В корзину' }).waitFor();
  await shot(ruCustomer.page, '12-ru-product');
  step('Russian UI is selected from Telegram language_code');

  // ------------------------------------------------------------ deep link (t.me/<bot>/<app>?startapp=p_<id>)
  const linked = await persona(500000000 + (Date.now() % 1_000_000), 'Link', 'uz', { startParam: `p_${productId}` });
  await linked.page.goto(BASE);
  await linked.page.waitForURL(new RegExp(`#/products/${productId}$`));
  await linked.page.getByRole('button', { name: "Savatga qo'shish" }).waitFor();
  step('startapp deep link opens the product screen');

  const allErrors = [seller, admin, customer, ruCustomer, linked].flatMap((p) => p.errors);
  assert.deepEqual(allErrors, [], `browser errors: ${allErrors.join('\n')}`);
  console.log(`\nAll E2E steps passed. Screenshots: ${SHOTS}`);
} finally {
  await browser.close();
}
