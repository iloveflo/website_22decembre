// @ts-check
const { test, expect } = require('@playwright/test');
const { getActiveProductWithMultipleImages, getActiveProductWithStock } = require('./helpers/auth');

test.describe('2.3.1.5. Chức năng xem chi tiết sản phẩm (SC05)', () => {
  test('TC_SC05_01 [HV] - Hiển thị đầy đủ thông tin sản phẩm và gallery hình ảnh', async ({ page, request }) => {
    const detail = await getActiveProductWithMultipleImages(request);
    const product = detail.product;

    await page.goto(`/product/${product.slug}`);
    await expect(page.locator('.product-details-page h2.title')).toHaveText(product.name);
    await expect(page.locator('.price-wrapper')).toBeVisible();

    const thumbs = page.locator('.thumb-list img.thumb');
    const mainImage = page.locator('img.main-image').last();
    await expect(thumbs.nth(1)).toBeVisible();

    const beforeSrc = (await mainImage.getAttribute('src')) || '';
    await thumbs.nth(1).click();
    await expect(thumbs.nth(1)).toHaveClass(/active/);
    await expect(page.locator('img.main-image').last()).not.toHaveAttribute('src', beforeSrc);
  });

  test('TC_SC05_02 [KHV] - Không cho phép thêm sản phẩm vào giỏ khi chưa chọn biến thể', async ({ page, request }) => {
    const detail = await getActiveProductWithStock(request);
    const product = detail.product;

    await page.goto(`/product/${product.slug}`);
    await expect(page.locator('.product-details-page h2.title')).toBeVisible();

    await page.locator('button.add-cart-btn').click();
    const toast = page.locator('.center-toast');
    await expect(toast).toBeVisible();
    await expect(toast).toHaveText(/Vui lòng chọn (kích thước|màu sắc)!/);
  });
});
