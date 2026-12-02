// @ts-check
const { test, expect } = require('@playwright/test');
const {
  ensureStaffAccount,
  loginByApi,
  loginAsRole,
  createTestProductViaApi,
  deleteTestProductViaApi,
} = require('./helpers/auth');

async function createTestOrderViaApi(request, initialStatus = 'pending') {
  const { product, headers } = await createTestProductViaApi(request, {
    name: `SP Order Test ${Date.now()}`,
    price: 300000,
    variants: [{ variant_attributes: { Màu: 'Đen', Size: 'L' }, quantity: 10 }],
  });

  const checkoutRes = await request.post('/api/checkout/process', {
    data: {
      full_name: 'Khách Kiểm Thử',
      email: 'order.test@example.com',
      phone: '0909998888',
      address: 'Hà Nội',
      payment_method: 'cod',
      session_id: `pw_sess_${Date.now()}`,
      items: [
        {
          id: product.id,
          quantity: 1,
          attributes: { Màu: 'Đen', Size: 'L' },
        },
      ],
    },
    headers: { Accept: 'application/json' },
  });
  expect(checkoutRes.status()).toBe(200);
  const { order_code: orderCode } = await checkoutRes.json();

  if (initialStatus !== 'pending') {
    const statusRes = await request.put(`/api/admin/${orderCode}/status`, {
      headers,
      data: { order_status: initialStatus },
    });
    expect(statusRes.ok()).toBeTruthy();
  }

  return { orderCode, productId: product.id, headers };
}

test.describe('2.3.2.2. Chức năng quản lý đơn hàng (SC09)', () => {
  test('TC_SC09_01 [HV] - Cập nhật trạng thái đơn hàng từ Chờ xác nhận sang Đã xác nhận', async ({ page, request }) => {
    const staff = await ensureStaffAccount(request);
    await loginByApi(request, staff);
    await loginAsRole(page, request, staff);

    const { orderCode, productId, headers } = await createTestOrderViaApi(request, 'pending');

    try {
      await page.goto('/admin/quan-ly-don-hang');
      const row = page.locator('table tbody tr', { hasText: orderCode });
      await expect(row).toBeVisible();
      await row.locator('button:has-text("Xem chi tiết")').click();

      const modal = page.locator('.admin-modal');
      await expect(modal).toBeVisible();

      await modal.locator('.modal-select').nth(0).selectOption('confirmed');
      await modal.locator('button:has-text("Lưu Thay Đổi")').click();

      await expect(page.locator('.confirm-modal')).toBeVisible();
      await page.locator('.confirm-modal button.btn-confirm').click();

      await expect(page.locator('.custom-notification')).toContainText('Cập nhật trạng thái thành công!');

      const detailRes = await request.get(`/api/admin/orders/${orderCode}`, { headers });
      expect(detailRes.ok()).toBeTruthy();
      const orderDetail = await detailRes.json();
      expect(orderDetail.order_status).toBe('confirmed');
    } finally {
      await deleteTestProductViaApi(request, productId, headers);
    }
  });

  test('TC_SC09_02 [HV] - Cập nhật trạng thái đơn hàng từ Đang giao sang Hoàn thành', async ({ page, request }) => {
    const staff = await ensureStaffAccount(request);
    await loginByApi(request, staff);
    await loginAsRole(page, request, staff);

    const { orderCode, productId, headers } = await createTestOrderViaApi(request, 'shipping');

    try {
      await page.goto('/admin/quan-ly-don-hang');
      const row = page.locator('table tbody tr', { hasText: orderCode });
      await expect(row).toBeVisible();
      await row.locator('button:has-text("Xem chi tiết")').click();

      const modal = page.locator('.admin-modal');
      await modal.locator('.modal-select').nth(0).selectOption('completed');
      await modal.locator('button:has-text("Lưu Thay Đổi")').click();

      const [updateRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes(`/${orderCode}/status`)),
        page.locator('.confirm-modal button.btn-confirm').click(),
      ]);

      expect(updateRes.status()).toBe(200);
      await expect(page.locator('.custom-notification')).toContainText('Cập nhật trạng thái thành công!');

      const detailRes = await request.get(`/api/admin/orders/${orderCode}`, { headers });
      expect(detailRes.ok()).toBeTruthy();
      const orderDetail = await detailRes.json();
      expect(orderDetail.order_status).toBe('completed');
      expect(orderDetail.payment_status).toBe('paid');
    } finally {
      await deleteTestProductViaApi(request, productId, headers);
    }
  });

  test('TC_SC09_03 [HV] - Chức năng in hóa đơn bán hàng cho đơn hàng', async ({ page, request, context }) => {
    const staff = await ensureStaffAccount(request);
    await loginByApi(request, staff);
    await loginAsRole(page, request, staff);

    const { orderCode, productId, headers } = await createTestOrderViaApi(request, 'pending');

    try {
      await page.goto('/admin/quan-ly-don-hang');
      const row = page.locator('table tbody tr', { hasText: orderCode });
      await row.locator('button:has-text("Xem chi tiết")').click();

      const popupPromise = context.waitForEvent('page');
      await page.locator('.admin-modal button:has-text("In Hóa Đơn")').click();
      const printPage = await popupPromise;

      await expect(printPage.locator('body')).toContainText(orderCode);
      await expect(printPage.locator('body')).toContainText('22.Décembre');
      await printPage.close();
    } finally {
      await deleteTestProductViaApi(request, productId, headers);
    }
  });

  test('TC_SC09_04 [HV] - Lọc danh sách đơn hàng theo trạng thái Chờ xác nhận', async ({ page, request }) => {
    const staff = await ensureStaffAccount(request);
    await loginAsRole(page, request, staff);

    await page.goto('/admin/quan-ly-don-hang');
    await page.locator('select').first().selectOption('pending');

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/orders') && r.url().includes('status=pending')),
      page.locator('button:has-text("Lọc dữ liệu")').click(),
    ]);

    const rows = page.locator('table tbody tr');
    const count = await rows.count();
    for (let i = 0; i < count; i++) {
      await expect(rows.nth(i)).toContainText('Chờ xác nhận');
    }
  });
});
