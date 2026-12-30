import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const target = process.argv[2];
assert.ok(target, 'Pass a prebuilt project directory or an HTTPS deployment URL');
const local = !target.startsWith('https://');
const server = local ? await (await import('./preview-guest.mjs')).previewGuest(target) : null;
const origin = server?.origin ?? new URL(target).origin;

let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  for (const width of [1440, 390]) {
    // A new context has no saved session. Hosted checks never insert a ticket.
    const page = await browser.newPage({ viewport: { width, height: 920 }, reducedMotion: 'reduce' });
    page.setDefaultTimeout(local ? 12000 : 30000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (!response.ok() && response.status() !== 304) {
        errors.push(response.status() + ' ' + new URL(response.url()).pathname);
      }
    });
    await page.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      const allowed = request.method() === 'GET'
        ? /^(?:\/|\/login|\/try\/(?:tickets|calls|audit|showcase)|\/assets\/[\w.-]+|\/api\/(?:tickets|ticket\/[\da-f-]{36}|notes|logs|calls))$/.test(url.pathname)
        : (url.pathname === '/api/workspace' && ['POST', 'DELETE'].includes(request.method())) ||
          (local && request.method() === 'POST' && url.pathname === '/api/showcase' && !url.search) ||
          (local && /^\/api\/(?:ticket|notes|call)(?:\/[\da-f-]{36})?$/.test(url.pathname));
      if (url.origin !== origin || !allowed) {
        errors.push(request.method() + ' ' + url.pathname);
        return route.abort();
      }
      return route.continue();
    });
    const button = name => page.getByRole('button', { name, exact: true });
    const checkLayout = async () => assert.equal(await page.evaluate(() =>
      document.documentElement.scrollWidth <= window.innerWidth), true, 'Page overflows at ' + width);
    const shot = async name => {
      if (local && process.env.NEXUS_SCREENSHOTS === '1') {
        await page.screenshot({ path: 'tmp/supabase-' + name + '-' + width + '.png', fullPage: true });
      }
    };
    const fillTicket = async (form, subject) => {
      assert.ok(local, 'Test records must stay on the local database');
      await form.getByLabel('Customer Name', { exact: true }).fill('Local Check');
      await form.getByLabel('Customer Email', { exact: true }).fill('local@example.test');
      await form.getByLabel('Subject', { exact: true }).fill(subject);
      await form.getByLabel('Description', { exact: true }).fill('Verify saved support requests');
    };
    try {
      const health = await page.request.get(origin + '/api/ping');
      assert.equal(health.status(), 200, 'API health');
      assert.deepEqual(await health.json(), { status: 'ok', database: 'supabase', aiEnabled: false });
      if (!local && process.env.GITHUB_SHA) assert.equal(health.headers()['x-nexusdesk-revision'], process.env.GITHUB_SHA);
      const denied = await page.request.get(origin + '/api/tickets', { headers: { 'x-nexusdesk': 'workspace' } });
      assert.equal(denied.status(), 401, 'No cookie must mean no ticket access');
      await page.goto(origin + '/login');
      await page.getByRole('heading', { level: 1, name: /what needs attention/i }).waitFor();
      assert.equal(await page.locator('input[type=password]').count(), 0);
      assert.equal(await page.locator('input[name=subject]').inputValue(), '');
      await checkLayout();
      await shot('landing');
      const links = page.getByRole('link', { name: /open (the )?workspace/i });
      assert.equal(await links.count(), 2);
      await links.nth(width < 500 ? 1 : 0).click();
      await page.waitForURL(origin + '/try/tickets');
      await page.getByText('No tickets yet.', { exact: false }).waitFor();
      await page.getByText('Supabase connected').waitFor();
      const cookie = (await page.context().cookies()).find(item => item.name === '__Host-nexusdesk');
      assert.ok(cookie?.httpOnly && cookie.secure && cookie.sameSite === 'Strict', 'Private cookie required');
      const lifetime = cookie.expires - Date.now() / 1000;
      assert.ok(lifetime > 86300 && lifetime <= 86401, 'Expected a 24-hour guest cookie');
      await checkLayout();
      await shot('empty');
      await page.goto(origin + '/try/showcase');
      await page.getByRole('heading', { name: 'AI reply demo' }).waitFor();
      await checkLayout();
      if (local) {
        const suggest = button('Show suggested reply');
        await suggest.press('Enter');
        await page.getByText('Prewritten example', {exact:true}).waitFor();
        await page.getByRole('link', { name:'fix-01' }).click();
        await page.locator('li#fix-01').waitFor();
        await checkLayout();
        await shot('showcase');
        await page.getByRole('button',{name:/I changed phones/}).press('Space');
        await suggest.click();
        await page.getByRole('link', { name:'fix-04' }).waitFor();
        await page.getByRole('button',{name:/bicycle parking/}).click();
        await suggest.click();
        await page.getByText('Insufficient evidence',{exact:true}).waitFor();
        await page.goto(origin + '/try/tickets');
        await page.getByText('No tickets yet.', {exact:false}).waitFor();
        await page.goto(origin + '/');
        await fillTicket(page.locator('form'), 'Landing intake');
        await button('Save and open ticket').click();
        await page.getByRole('heading', { name: 'Landing intake' }).waitFor();
        await page.getByLabel('Assign to me', { exact: true }).check();
        await page.getByLabel('Update status').selectOption('in_progress');
        await button('Save changes').click();
        await page.getByText('Ticket saved.').waitFor();
        await page.getByLabel('New note').fill('Verified in local database');
        await button('Add note').click();
        await page.getByText('Verified in local database').waitFor();
        await button('Call customer').click();
        await button('End call').click();
        await page.getByText('ended', { exact: true }).first().waitFor();
        await page.reload();
        await page.getByText('Landing intake', { exact: true }).first().click();
        await page.getByText('Verified in local database').waitFor();
        assert.equal(await page.getByLabel('Assign to me', { exact: true }).isChecked(), true);
        assert.equal(await page.getByLabel('Update status').inputValue(), 'in_progress');
        await checkLayout();
        await shot('ticket');
        await button('Create Ticket').click();
        await fillTicket(page.getByRole('dialog'), 'Queue intake');
        await button('Create').click();
        await page.getByRole('heading', { name: 'Queue intake' }).waitFor();
        assert.equal(await page.evaluate(() => sessionStorage.length + localStorage.length), 0);
      }
      await page.goto(origin + '/try/calls');
      await page.getByText(local ? 'ended' : 'No calls yet.', { exact: true }).first().waitFor();
      await page.goto(origin + '/try/audit');
      for (const action of local ? ['ticket.created','ticket.updated','note.created','call.started','call.ended'] : ['No audit logs yet.']) {
        await page.getByText(action, { exact: true }).first().waitFor();
      }
      await checkLayout();
      page.once('dialog', dialog => dialog.accept());
      await button('Delete workspace').click();
      await page.waitForURL(origin + '/');
      await links.first().waitFor();
      assert.equal((await page.context().cookies()).some(c => c.name === '__Host-nexusdesk'), false);
      assert.deepEqual(errors, []);
      console.log('PASS ' + (local ? 'local Supabase lifecycle' : 'hosted empty workspace') + ', cookie, routes, layout and cleanup at ' + width + 'px');
    } catch (error) {
      console.error('Browser check failed on ' + new URL(page.url()).pathname, errors);
      await shot('failed');
      throw error;
    } finally {
      if ((await page.context().cookies()).some(c => c.name === '__Host-nexusdesk')) {
        await page.request.delete(origin + '/api/workspace', { headers: { 'x-nexusdesk': 'workspace' }, data: { confirm: true } });
      }
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await server?.close();
}
