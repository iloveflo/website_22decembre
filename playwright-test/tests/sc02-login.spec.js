// @ts-check
const { test, expect } = require('@playwright/test');
const { ACCOUNTS, loginViaUI, setCachedAuth } = require('./helpers/auth');

test.describe('2.3.1.2. Chức năng đăng nhập (SC02)', () => {
  test('TC_SC02_01 [HV] - Đăng nhập thành công bằng tài khoản User', async ({ page, request }) => {
    const resPromise = page.waitForResponse((res) => res.url().includes('/api/login'));

    await loginViaUI(page, {
      email: ACCOUNTS.user.email,
      password: ACCOUNTS.user.password,
    });

    const loginRes = await resPromise;
    expect(loginRes.status()).toBe(200);

    await page.waitForURL((url) => url.pathname === '/');

    const token = await page.evaluate(() => localStorage.getItem('token'));
    const role = await page.evaluate(() => localStorage.getItem('user_role'));
    expect(token).toBeTruthy();
    expect(token.startsWith('Bearer ')).toBe(false);
    expect(role).toBe('user');

    const meRes = await request.get('/api/me', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    expect(meRes.ok()).toBeTruthy();
    const me = await meRes.json();
    setCachedAuth(ACCOUNTS.user.email, {
      token,
      role,
      id: me.id,
      full_name: me.full_name,
      email: me.email,
    });

    await expect(page.locator('.header-actions .username')).toBeVisible();
  });

  test('TC_SC02_02 [HV] - Đăng nhập thành công bằng tài khoản Admin', async ({ page, request }) => {
    const resPromise = page.waitForResponse((res) => res.url().includes('/api/login'));

    await loginViaUI(page, {
      email: ACCOUNTS.admin.email,
      password: ACCOUNTS.admin.password,
    });

    const loginRes = await resPromise;
    expect(loginRes.status()).toBe(200);

    await page.waitForURL((url) => url.pathname.startsWith('/admin'));

    const token = await page.evaluate(() => localStorage.getItem('token'));
    const role = await page.evaluate(() => localStorage.getItem('user_role'));
    expect(token).toBeTruthy();
    expect(role).toBe('admin');

    const meRes = await request.get('/api/me', {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    expect(meRes.ok()).toBeTruthy();
    const me = await meRes.json();
    setCachedAuth(ACCOUNTS.admin.email, {
      token,
      role,
      id: me.id,
      full_name: me.full_name,
      email: me.email,
    });

    const sidebarText = await page.locator('.admin-sidebar .sidebar-nav').innerText();
    expect(sidebarText).toContain('Quản lý người dùng');
    expect(sidebarText).toContain('Quản lý khuyến mãi');
    expect(sidebarText).toContain('Quản lý danh mục');
    expect(sidebarText).toContain('Thống kê báo cáo');
  });

  test('TC_SC02_03 [KHV] - Từ chối đăng nhập khi mật khẩu không chính xác', async ({ page }) => {
    const responsePromise = page.waitForResponse((res) => res.url().includes('/api/login'));

    await loginViaUI(page, {
      email: ACCOUNTS.user.email,
      password: 'mat_khau_sai',
    });

    const response = await responsePromise;
    expect(response.status()).toBe(401);

    await expect(page.locator('p.error-msg')).toHaveText('Sai thông tin đăng nhập');
    const token = await page.evaluate(() => localStorage.getItem('token'));
    expect(token).toBeNull();
  });
});
