// @ts-check
const { test, expect } = require('@playwright/test');

test.describe('2.3.1.4. Chức năng tìm kiếm sản phẩm (SC04)', () => {
  test('TC_SC04_01 [HV] - Tìm kiếm sản phẩm với từ khóa có kết quả', async ({ page }) => {
    await page.goto('/');
    await page.locator('button.search-toggle').click();
    await page.locator('input.search-input').fill('áo khoác');
    await page.locator('button.search-btn').click();

    await page.waitForURL(/\/search\?keyword=/);
    expect(new URL(page.url()).searchParams.get('keyword')).toBe('áo khoác');

    await expect(page.locator('.product-card').first()).toBeVisible();
    await expect(page.locator('.no-products')).toHaveCount(0);
  });

  test('TC_SC04_02 [KHV] - Hiển thị thông báo khi từ khóa không có kết quả', async ({ page }) => {
    const keyword = 'xyzabc123notexist';
    await page.goto('/');
    await page.locator('button.search-toggle').click();
    await page.locator('input.search-input').fill(keyword);
    await page.locator('input.search-input').press('Enter');

    await page.waitForURL(`/search?keyword=${keyword}`);
    await expect(page.locator('.no-products p')).toHaveText(
      `Không tìm thấy sản phẩm nào phù hợp với từ khóa "${keyword}"`
    );
    await expect(page.locator('.product-card')).toHaveCount(0);
  });

  test('TC_SC04_03 [KHV] - Hành vi tìm kiếm khi từ khóa rỗng', async ({ page }) => {
    await page.goto('/');
    await page.locator('button.search-toggle').click();
    await page.locator('input.search-input').fill('');
    await page.locator('button.search-btn').click();

    await expect(page).toHaveURL(/\/$/);

    const [response] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/search')),
      page.goto('/search?keyword='),
    ]);

    expect(response.status()).toBe(200);
    await expect(page.locator('.product-card').first()).toBeVisible();
  });
});
