// @ts-check
const { test, expect } = require('@playwright/test');
const {
  getActiveProductWithStock,
  getTwoActiveProductsWithStock,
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

test.describe('2.3.1.6. Chức năng quản lý giỏ hàng (SC06)', () => {
  test('TC_SC06_01 [HV] - Thêm sản phẩm vào giỏ hàng của khách vãng lai', async ({ page, request }) => {
    const detail = await getActiveProductWithStock(request);
    const product = detail.product;
    const variant = product.variants.find((v) => v.quantity > 0);
    const attrs = variant.variant_attributes || {};

    await page.goto(`/product/${product.slug}`);
    await selectVariantOnDetailPage(page, variant);

    const [addRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/cart/add')),
      page.locator('button.add-cart-btn').click(),
    ]);

    expect(addRes.status()).toBe(200);
    await expect(page.locator('.center-toast')).toContainText('Đã thêm sản phẩm vào giỏ hàng!');

    await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/cart') && res.request().method() === 'GET'),
      page.locator('a.cart-btn').click(),
    ]);
    const row = page.locator('.cart-table tbody tr').first();
    await expect(row).toBeVisible();
    await expect(row).toContainText(product.name);
    for (const [k, v] of Object.entries(attrs)) {
      await expect(row.locator('.attributes')).toContainText(`${k}: ${v}`);
    }
  });

  test('TC_SC06_02 [KHV] - Chặn khi số lượng cập nhật vượt quá tồn kho (BVA)', async ({ page, request }) => {
    const { product, headers } = await createTestProductViaApi(request, {
      name: `SP BVA Cart ${Date.now()}`,
      variants: [{ variant_attributes: { Màu: 'Đen', Size: 'L' }, quantity: 5 }],
    });

    try {
      await page.goto(`/product/${product.slug}`);
      await selectVariantOnDetailPage(page, product.variants[0]);
      await page.locator('.qty-box input[type="number"]').fill('5');

      await Promise.all([
        page.waitForResponse((res) => res.url().includes('/api/cart/add')),
        page.locator('button.add-cart-btn').click(),
      ]);

      await Promise.all([
        page.waitForResponse((res) => res.url().includes('/api/cart') && res.request().method() === 'GET'),
        page.locator('a.cart-btn').click(),
      ]);
      await expect(page.locator('.cart-table tbody tr').first()).toBeVisible();

      await page.locator('button.btn-qty.increase').first().click();
      await expect(page.locator('.custom-notification')).toContainText('Kho chỉ còn 5 sản phẩm!');
      await expect(page.locator('input.qty-input').first()).toHaveValue('5');
    } finally {
      await deleteTestProductViaApi(request, product.id, headers);
    }
  });

  test('TC_SC06_03 [HV] - Xóa một sản phẩm khỏi giỏ hàng qua Modal xác nhận', async ({ page, request }) => {
    const twoProducts = await getTwoActiveProductsWithStock(request);
    expect(twoProducts).toHaveLength(2);

    for (const item of twoProducts) {
      await page.goto(`/product/${item.product.slug}`);
      await selectVariantOnDetailPage(page, item.variant);
      await Promise.all([
        page.waitForResponse((r) => r.url().includes('/api/cart/add')),
        page.locator('button.add-cart-btn').click(),
      ]);
    }

    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/cart') && r.request().method() === 'GET'),
      page.locator('a.cart-btn').click(),
    ]);
    const rows = page.locator('.cart-table tbody tr');
    await expect(rows).toHaveCount(2);

    await rows.first().locator('button.btn-remove').click();
    await expect(page.locator('.modal-box')).toBeVisible();
    await page.locator('.modal-box button.btn-confirm').click();

    await expect(page.locator('.custom-notification')).toContainText('Đã xóa sản phẩm thành công!');
    await expect(rows).toHaveCount(1);
  });

  test('TC_SC06_04 [KHV] - Từ chối thêm sản phẩm hết hàng vào giỏ (BVA)', async ({ page, request }) => {
    const { product, headers } = await createTestProductViaApi(request, {
      name: `SP Hết Hàng ${Date.now()}`,
      variants: [
        { variant_attributes: { Màu: 'Đen', Size: 'L' }, quantity: 0 },
        { variant_attributes: { Màu: 'Đen', Size: 'M' }, quantity: 5 },
      ],
    });

    try {
      await page.goto(`/product/${product.slug}`);
      await selectVariantOnDetailPage(page, product.variants[0]);
      await page.locator('button.add-cart-btn').click();

      await expect(page.locator('.center-toast')).toContainText('Sản phẩm hiện đã hết hàng!');
    } finally {
      await deleteTestProductViaApi(request, product.id, headers);
    }
  });
});
