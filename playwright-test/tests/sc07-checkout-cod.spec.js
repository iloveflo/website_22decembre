// @ts-check
const { test, expect } = require('@playwright/test');
const {
  ACCOUNTS,
  loginByApi,
  loginAsRole,
  getActiveProductWithStock,
  createTestProductViaApi,
  deleteTestProductViaApi,
} = require('./helpers/auth');

async function selectVariantOnDetailPage(page, variant) {
  const attrs = variant.variant_attributes || {};
  const size = attrs.Size || variant.size;
  const color = attrs['Màu'] || variant.color_name || variant.color_code;

  if (size) {
    await page.locator('.size-list button.size-btn', { hasText: new RegExp(`^${size}$`) }).first().click();
  }
  if (color) {
    await page.locator(`.color-list .color-circle[title="${color}"]`).first().click();
  }
}

test.describe('2.3.1.7. Chức năng đặt hàng và thanh toán COD (SC07)', () => {
  test('TC_SC07_01 [HV] - Tạo đơn hàng COD với thông tin hợp lệ qua Modal Checkout', async ({ page, request }) => {
    await loginAsRole(page, request, 'user');
    const { product, headers } = await createTestProductViaApi(request, {
      name: `SP COD Test ${Date.now()}`,
      price: 250000,
      variants: [{ variant_attributes: { Màu: 'Đen', Size: 'L' }, quantity: 10 }],
    });

    try {
      await page.goto(`/product/${product.slug}`);
      await selectVariantOnDetailPage(page, product.variants[0]);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/cart/add')),
        page.locator('button.add-cart-btn').click(),
      ]);

      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/cart') && r.request().method() === 'GET'),
        page.locator('a.cart-btn').click(),
      ]);
      await expect(page.locator('.cart-table tbody tr').first()).toBeVisible();
      await page.locator('button.btn-checkout').click();

      await expect(page.locator('.checkout-modal')).toBeVisible();
      await page.locator('input[placeholder="Nhập họ tên"]').fill('Nguyễn Văn A');
      await page.locator('input[placeholder="Nhập email"]').fill(ACCOUNTS.user.email);
      await page.locator('input[placeholder="Nhập số điện thoại (10 số)"]').fill('0901234567');
      await page.locator('textarea[placeholder="Nhập địa chỉ chi tiết"]').fill('Hà Nội');

      const [checkoutRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/checkout/process')),
        page.locator('.checkout-modal button.btn-confirm').click(),
      ]);

      expect(checkoutRes.status()).toBe(200);
      const checkoutData = await checkoutRes.json();
      expect(checkoutData.order_code).toMatch(/^ORD\d+[A-Z0-9]{4}$/);

      await expect(page.locator('.custom-notification')).toContainText('Đặt hàng thành công!');
      await expect(page.locator('.empty-cart')).toBeVisible();

      const orderRes = await request.get(`/api/admin/orders/${checkoutData.order_code}`, { headers });
      expect(orderRes.ok()).toBeTruthy();
      const orderDetail = await orderRes.json();
      expect(orderDetail.order_status).toBe('pending');
      expect(orderDetail.payment_status).toBe('pending');
      expect(orderDetail.payment_method).toBe('cod');

      const prodRes = await request.get(`/api/admin/products/${product.id}`, { headers });
      const prodDetail = await prodRes.json();
      expect(prodDetail.variants[0].quantity).toBe(9);
    } finally {
      await deleteTestProductViaApi(request, product.id, headers);
    }
  });

  test('TC_SC07_02 [HV] - Kiểm tra công thức tính tổng tiền sau khi áp dụng mã giảm giá', async ({ page, request }) => {
    await loginAsRole(page, request, 'user');
    const adminAuth = await loginByApi(request, ACCOUNTS.admin);
    const adminHeaders = { Authorization: `Bearer ${adminAuth.token}`, Accept: 'application/json' };

    const { product, headers: staffHeaders } = await createTestProductViaApi(request, {
      name: `SP Coupon Test ${Date.now()}`,
      price: 300000,
      variants: [{ variant_attributes: { Màu: 'Đen', Size: 'L' }, quantity: 10 }],
    });

    const couponCode = `PW${Date.now().toString().slice(-6)}`;
    const couponRes = await request.post('/api/admin/coupons', {
      headers: adminHeaders,
      data: {
        code: couponCode,
        description: 'Playwright test fixed 50k',
        discount_type: 'fixed',
        discount_value: 50000,
        min_order_value: 200000,
        max_discount: 50000,
        usage_limit: 10,
        start_date: '2025-01-01 00:00:00',
        end_date: '2027-12-31 23:59:59',
        status: 'active',
      },
    });
    expect(couponRes.status()).toBe(201);
    const couponBody = await couponRes.json();
    const couponId = couponBody.data?.id || couponBody.id;

    try {
      await page.goto(`/product/${product.slug}`);
      await selectVariantOnDetailPage(page, product.variants[0]);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/cart/add')),
        page.locator('button.add-cart-btn').click(),
      ]);

      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/cart') && r.request().method() === 'GET'),
        page.locator('a.cart-btn').click(),
      ]);
      await expect(page.locator('.cart-table tbody tr').first()).toBeVisible();

      await page.locator('.coupon-input-group input').fill(couponCode);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/cart/check-coupon')),
        page.locator('.coupon-input-group button').click(),
      ]);

      await expect(page.locator('.cart-summary')).toContainText('-50.000');
      await expect(page.locator('.total-price')).toContainText('250.000');

      await page.locator('button.btn-checkout').click();
      await page.locator('input[placeholder="Nhập họ tên"]').fill('Nguyễn Văn A');
      await page.locator('input[placeholder="Nhập email"]').fill(ACCOUNTS.user.email);
      await page.locator('input[placeholder="Nhập số điện thoại (10 số)"]').fill('0901234567');
      await page.locator('textarea[placeholder="Nhập địa chỉ chi tiết"]').fill('Hà Nội');

      const [checkoutRes] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/checkout/process')),
        page.locator('.checkout-modal button.btn-confirm').click(),
      ]);

      expect(checkoutRes.status()).toBe(200);
      const checkoutData = await checkoutRes.json();

      const orderRes = await request.get(`/api/admin/orders/${checkoutData.order_code}`, {
        headers: staffHeaders,
      });
      expect(orderRes.ok()).toBeTruthy();
      const orderDetail = await orderRes.json();
      expect(Number(orderDetail.total_amount)).toBe(250000);
    } finally {
      await deleteTestProductViaApi(request, product.id, staffHeaders);
      await request.delete(`/api/admin/coupons/${couponId}`, { headers: adminHeaders });
    }
  });

  test('TC_SC07_03 [KHV] - Validation khi để trống trường số điện thoại giao hàng', async ({ page, request }) => {
    const detail = await getActiveProductWithStock(request);
    const variant = detail.product.variants.find((v) => v.quantity > 0);

    await page.goto(`/product/${detail.product.slug}`);
    await selectVariantOnDetailPage(page, variant);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/cart/add')),
      page.locator('button.add-cart-btn').click(),
    ]);

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/cart') && r.request().method() === 'GET'),
      page.locator('a.cart-btn').click(),
    ]);
    await page.locator('button.btn-checkout').click();

    await page.locator('input[placeholder="Nhập họ tên"]').fill('Nguyễn Văn A');
    await page.locator('input[placeholder="Nhập email"]').fill(ACCOUNTS.user.email);
    await page.locator('input[placeholder="Nhập số điện thoại (10 số)"]').fill('');
    await page.locator('textarea[placeholder="Nhập địa chỉ chi tiết"]').fill('Hà Nội');

    await page.locator('.checkout-modal button.btn-confirm').click();

    const phoneInput = page.locator('input[placeholder="Nhập số điện thoại (10 số)"]');
    const isMissing = await phoneInput.evaluate((el) => el.validity.valueMissing);
    expect(isMissing).toBe(true);
    await expect(page.locator('.checkout-modal')).toBeVisible();
  });

  test('TC_SC07_04 [KHV] - Từ chối số điện thoại sai định dạng', async ({ page, request }) => {
    const detail = await getActiveProductWithStock(request);
    const variant = detail.product.variants.find((v) => v.quantity > 0);

    await page.goto(`/product/${detail.product.slug}`);
    await selectVariantOnDetailPage(page, variant);
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/cart/add')),
      page.locator('button.add-cart-btn').click(),
    ]);

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/cart') && r.request().method() === 'GET'),
      page.locator('a.cart-btn').click(),
    ]);
    await page.locator('button.btn-checkout').click();

    await page.locator('input[placeholder="Nhập họ tên"]').fill('Nguyễn Văn A');
    await page.locator('input[placeholder="Nhập email"]').fill(ACCOUNTS.user.email);
    await page.locator('input[placeholder="Nhập số điện thoại (10 số)"]').fill('123abc');
    await page.locator('textarea[placeholder="Nhập địa chỉ chi tiết"]').fill('Hà Nội');

    await page.locator('.checkout-modal button.btn-confirm').click();

    const phoneInput = page.locator('input[placeholder="Nhập số điện thoại (10 số)"]');
    const patternMismatch = await phoneInput.evaluate((el) => el.validity.patternMismatch);
    expect(patternMismatch).toBe(true);
    await expect(page.locator('.checkout-modal')).toBeVisible();
  });
});
