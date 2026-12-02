// @ts-check
const { test, expect } = require('@playwright/test');
const { ACCOUNTS, ensureStaffAccount, loginByApi, loginAsRole } = require('./helpers/auth');

test.describe('2.3.3.1. Chức năng quản lý người dùng (SC10)', () => {
  test('TC_SC10_01 [HV] - Xóa mềm (soft delete) tài khoản nhân viên của Admin', async ({ page, request }) => {
    const adminAuth = await loginAsRole(page, request, 'admin');
    const headers = { Authorization: `Bearer ${adminAuth.token}`, Accept: 'application/json' };

    const suffix = Date.now();
    const email = `staff_del_${suffix}@example.com`;
    const createRes = await request.post('/api/admin/users', {
      headers,
      data: {
        username: `staff_del_${suffix}`,
        email,
        password: 'Staff@123',
        password_confirmation: 'Staff@123',
        full_name: 'Nhân Viên Xóa Test',
        phone: `09${String(suffix).slice(-8)}`,
        role: 'staff',
        current_admin_password: ACCOUNTS.admin.password,
      },
    });
    expect(createRes.status()).toBe(201);
    const createdBody = await createRes.json();
    const userId = createdBody.user.id;

    await page.goto('/admin/quan-ly-nguoi-dung');
    await page.locator('input[placeholder="Tìm tên, email, SĐT..."]').fill(email);

    const row = page.locator('table tbody tr', { hasText: email });
    await expect(row).toBeVisible();
    await row.locator('button:has-text("Xóa")').click();

    await page.getByRole('button', { name: 'Đồng ý' }).click();
    await expect(page.locator('table tbody tr', { hasText: email })).toHaveCount(0);

    // Kiểm tra nằm trong danh sách đã xóa mềm
    const deletedRes = await request.get('/api/admin/users/deleted', { headers });
    expect(deletedRes.ok()).toBeTruthy();
    const deletedList = await deletedRes.json();
    expect(deletedList.some((u) => u.id === userId)).toBe(true);

    // Kiểm tra đăng nhập bị từ chối với HTTP 403
    const capRes = await request.get('/api/captcha');
    const capJson = await capRes.json();
    const loginRes = await request.post('/api/login', {
      data: {
        email,
        password: 'Staff@123',
        key: capJson.data.key,
        captcha: process.env.TEST_CAPTCHA_CODE || '123456',
      },
      headers: { Accept: 'application/json' },
    });
    expect(loginRes.status()).toBe(403);
  });

  test('TC_SC10_02 [HV] - Xem danh sách và khôi phục tài khoản đã bị xóa mềm', async ({ page, request }) => {
    const adminAuth = await loginAsRole(page, request, 'admin');
    const headers = { Authorization: `Bearer ${adminAuth.token}`, Accept: 'application/json' };

    const suffix = Date.now();
    const email = `staff_res_${suffix}@example.com`;
    const createRes = await request.post('/api/admin/users', {
      headers,
      data: {
        username: `staff_res_${suffix}`,
        email,
        password: 'Staff@123',
        password_confirmation: 'Staff@123',
        full_name: 'Nhân Viên Khôi Phục',
        phone: `09${String(suffix).slice(-8)}`,
        role: 'staff',
        current_admin_password: ACCOUNTS.admin.password,
      },
    });
    expect(createRes.status()).toBe(201);
    const createdBody = await createRes.json();
    const userId = createdBody.user.id;

    const delRes = await request.delete(`/api/admin/users/${userId}`, { headers });
    expect(delRes.ok()).toBeTruthy();

    await page.goto('/admin/quan-ly-nguoi-dung');
    await page.locator('button:has-text("Xem tài khoản đã xóa")').click();

    const row = page.locator('table tbody tr', { hasText: email });
    await expect(row).toBeVisible();
    await row.locator('button:has-text("Khôi phục")').click();
    await page.getByRole('button', { name: 'Đồng ý' }).click();

    await expect(page.locator('table tbody tr', { hasText: email })).toHaveCount(0);

    // Kiểm tra user đã khôi phục thành công qua API
    const showRes = await request.get(`/api/admin/users/${userId}`, { headers });
    expect(showRes.ok()).toBeTruthy();
  });

  test('TC_SC10_03 [HV] - Tạo tài khoản nhân viên (Staff) mới của Admin', async ({ page, request }) => {
    await loginAsRole(page, request, 'admin');

    const suffix = Date.now();
    const username = `stafftest_${suffix}`;
    const email = `stafftest_${suffix}@example.com`;
    const phone = `09${String(suffix).slice(-8)}`;

    await page.goto('/admin/quan-ly-nguoi-dung');
    await page.locator('button:has-text("+ Thêm nhân viên mới")').click();

    await page.locator('input[placeholder="Tên đăng nhập"]').fill(username);
    await page.locator('input[placeholder="Địa chỉ email"]').fill(email);
    await page.locator('input[placeholder="Nhập tên đầy đủ"]').fill('Lê Nhân Viên');
    await page.locator('input[placeholder="VD: 0912345678 (10 số)"]').fill(phone);
    await page.locator('input[placeholder="Nhập địa chỉ nhân viên"]').fill('Hà Nội');
    await page.locator('input[placeholder="Tối thiểu 8 ký tự"]').fill('Staff@123');
    await page.locator('input[placeholder="Xác nhận lại mật khẩu"]').fill('Staff@123');
    await page.locator('input[placeholder="Bắt buộc để xác thực quyền tạo"]').fill(ACCOUNTS.admin.password);

    const [createRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/users') && r.request().method() === 'POST'),
      page.locator('button.btn-confirm-save').click(),
    ]);

    expect(createRes.status()).toBe(201);
    const createdBody = await createRes.json();
    expect(createdBody.user.role).toBe('staff');
  });

  test('TC_SC10_04 [KHV] - Ngăn chặn nhân viên truy cập chức năng quản lý người dùng của Admin', async ({ page, request }) => {
    const staff = await ensureStaffAccount(request);
    const staffAuth = await loginByApi(request, staff);
    await loginAsRole(page, request, staff);

    await page.goto('/admin/quan-ly-nguoi-dung');
    await page.waitForURL((url) => url.pathname === '/admin');

    const sidebarText = await page.locator('.admin-sidebar .sidebar-nav').innerText();
    expect(sidebarText).not.toContain('Quản lý người dùng');

    const apiRes = await request.get('/api/admin/users', {
      headers: {
        Authorization: `Bearer ${staffAuth.token}`,
        Accept: 'application/json',
      },
    });
    expect(apiRes.status()).toBe(403);
  });
});
