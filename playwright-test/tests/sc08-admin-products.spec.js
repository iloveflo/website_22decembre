// @ts-check
const { test, expect } = require('@playwright/test');
const {
  ensureStaffAccount,
  loginByApi,
  loginAsRole,
  createTestProductViaApi,
  deleteTestProductViaApi,
} = require('./helpers/auth');

test.describe('2.3.2.1. Chức năng quản lý sản phẩm (SC08)', () => {
  test('TC_SC08_01 [HV] - Tạo sản phẩm mới kèm biến thể thành công', async ({ page, request }) => {
    const staff = await ensureStaffAccount(request);
    const staffAuth = await loginAsRole(page, request, staff);
    const headers = { Authorization: `Bearer ${staffAuth.token}`, Accept: 'application/json' };

    const productName = `Áo khoác Vintage Đen ${Date.now()}`;

    await page.goto('/admin/quan-ly-san-pham');
    await page.locator('button.btn.primary:has-text("+ Thêm sản phẩm")').click();

    const modal = page.locator('.overlay .modal');
    await expect(modal).toBeVisible();

    await modal.locator('.form-group:has-text("Tên sản phẩm") input').fill(productName);

    const parentSelect = modal.locator('.form-group:has-text("Nhóm sản phẩm") select');
    const parentValue = await parentSelect.locator('option:not([value=""])').first().getAttribute('value');
    await parentSelect.selectOption(parentValue);

    const childSelect = modal.locator('.form-group:has-text("Danh mục") select');
    const childValue = await childSelect.locator('option:not([value=""])').first().getAttribute('value');
    await childSelect.selectOption(childValue);

    await modal.locator('.form-group:has-text("Giá gốc") input').fill('450000');

    const variantRow = modal.locator('.variant-table tbody tr').first();
    await variantRow.locator('select').nth(0).selectOption('Đen');
    await variantRow.locator('select').nth(1).selectOption('L');
    await variantRow.locator('input[type="number"]').fill('10');

    const [createRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/admin/products') && r.request().method() === 'POST'),
      modal.locator('button[type="submit"]').click(),
    ]);

    expect(createRes.status()).toBe(201);
    const createdBody = await createRes.json();
    const productId = createdBody.data.id;

    try {
      await expect(page.locator('.swal2-title')).toHaveText('Thành công');
      await expect(page.locator('.swal2-html-container')).toContainText('Lưu sản phẩm thành công');
      await page.locator('button.swal2-confirm').click();

      const detailRes = await request.get(`/api/admin/products/${productId}`, { headers });
      expect(detailRes.ok()).toBeTruthy();
      const detail = await detailRes.json();
      expect(detail.variants[0].quantity).toBe(10);
      expect(detail.variants[0].variant_attributes).toEqual({ Màu: 'Đen', Size: 'L' });
    } finally {
      await deleteTestProductViaApi(request, productId, headers);
    }
  });

  test('TC_SC08_02 [KHV] - Validation khi nhập giá bán là số âm', async ({ page, request }) => {
    const staff = await ensureStaffAccount(request);
    await loginAsRole(page, request, staff);

    await page.goto('/admin/quan-ly-san-pham');
    await page.locator('button.btn.primary:has-text("+ Thêm sản phẩm")').click();

    const modal = page.locator('.overlay .modal');
    await modal.locator('.form-group:has-text("Tên sản phẩm") input').fill('Áo khoác Lỗi Giá');

    const parentSelect = modal.locator('.form-group:has-text("Nhóm sản phẩm") select');
    const parentValue = await parentSelect.locator('option:not([value=""])').first().getAttribute('value');
    await parentSelect.selectOption(parentValue);

    const childSelect = modal.locator('.form-group:has-text("Danh mục") select');
    const childValue = await childSelect.locator('option:not([value=""])').first().getAttribute('value');
    await childSelect.selectOption(childValue);

    const priceInput = modal.locator('.form-group:has-text("Giá gốc") input');
    await priceInput.fill('-100000');

    await modal.locator('button[type="submit"]').click();

    const rangeUnderflow = await priceInput.evaluate((el) => el.validity.rangeUnderflow);
    expect(rangeUnderflow).toBe(true);
    await expect(modal).toBeVisible();
  });

  test('TC_SC08_03 [HV] - Cập nhật tồn kho biến thể về 0 và đồng bộ Storefront (BVA)', async ({ page, request }) => {
    const staff = await ensureStaffAccount(request);
    await loginAsRole(page, request, staff);

    const { product, headers } = await createTestProductViaApi(request, {
      name: `Áo Khoác BVA Test ${Date.now()}`,
      variants: [
        { variant_attributes: { Màu: 'Đen', Size: 'L' }, quantity: 10 },
        { variant_attributes: { Màu: 'Đen', Size: 'M' }, quantity: 5 },
      ],
    });

    try {
      await page.goto('/admin/quan-ly-san-pham');
      await page.locator('input[placeholder="Tìm theo tên, SKU..."]').fill(product.name);
      const targetRow = page.locator('table.table tbody tr', { hasText: product.name });
      await expect(targetRow).toBeVisible();

      await targetRow.locator('button:has-text("Sửa")').click();

      const modal = page.locator('.overlay .modal');
      await expect(modal).toBeVisible();

      await modal.locator('.variant-table tbody tr').first().locator('input[type="number"]').fill('0');
      await modal.locator('button[type="submit"]').click();

      await expect(page.locator('.swal2-html-container')).toContainText('Lưu sản phẩm thành công');
      await page.locator('button.swal2-confirm').click();

      await page.goto(`/product/${product.slug}`);
      await page.locator('.size-list button.size-btn', { hasText: /^L$/ }).click();
      await page.locator('.color-list .color-circle[title="Đen"]').click();
      await page.locator('button.add-cart-btn').click();

      await expect(page.locator('.center-toast')).toContainText('Sản phẩm hiện đã hết hàng!');
    } finally {
      await deleteTestProductViaApi(request, product.id, headers);
    }
  });

  test('TC_SC08_04 [HV] - Xóa mềm sản phẩm với SweetAlert xác nhận', async ({ page, request }) => {
    const staff = await ensureStaffAccount(request);
    await loginByApi(request, staff);
    await loginAsRole(page, request, staff);

    const { product, headers } = await createTestProductViaApi(request, {
      name: `Sản phẩm Xóa Test ${Date.now()}`,
      variants: [{ variant_attributes: { Màu: 'Đen', Size: 'M' }, quantity: 5 }],
    });

    await page.goto('/admin/quan-ly-san-pham');
    await page.locator('input[placeholder="Tìm theo tên, SKU..."]').fill(product.name);
    const targetRow = page.locator('table.table tbody tr', { hasText: product.name });
    await expect(targetRow).toBeVisible();

    await targetRow.locator('button:has-text("Xóa")').click();

    await expect(page.locator('.swal2-html-container')).toContainText('Bạn chắc chắn muốn xóa sản phẩm này?');
    await page.locator('button.swal2-confirm').click();

    await expect(page.locator('.swal2-title')).toHaveText('Đã xóa!');
    await expect(page.locator('.swal2-html-container')).toContainText('Sản phẩm đã được xóa thành công.');
    await page.locator('button.swal2-confirm').click();

    const checkRes = await request.get(`/api/admin/products/${product.id}`, { headers });
    expect(checkRes.status()).toBe(404);
  });
});
