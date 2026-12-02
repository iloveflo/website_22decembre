// @ts-check
const { test, expect } = require('@playwright/test');
const { ACCOUNTS } = require('./helpers/auth');

test.describe('2.3.1.3. Chức năng quên và đặt lại mật khẩu (SC03)', () => {
  test('TC_SC03_01 [HV] - Gửi yêu cầu đặt lại mật khẩu thành công', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.locator('input[placeholder="example@gmail.com"]').fill(ACCOUNTS.user.email);

    const [response] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/forgot-password')),
      page.locator('button.btn-submit').click(),
    ]);

    expect(response.status()).toBe(200);
    await expect(page.locator('.toast.success')).toContainText('Email khôi phục đã được gửi');
    await expect(page).toHaveURL(/\/forgot-password$/);
  });

  test('TC_SC03_02 [KHV] - Từ chối yêu cầu đặt lại mật khẩu với email không tồn tại', async ({ page }) => {
    await page.goto('/forgot-password');
    await page.locator('input[placeholder="example@gmail.com"]').fill('khongtontai@xyz.com');

    const [response] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/forgot-password')),
      page.locator('button.btn-submit').click(),
    ]);

    expect(response.status()).toBe(404);
    await expect(page.locator('.toast.error')).toContainText('Email không tồn tại trong hệ thống');
  });

  test('TC_SC03_03 [HV] - Kiểm tra màn hình đặt lại mật khẩu với liên kết mã (API thuần túy)', async ({ page }) => {
    // Nếu có mã thật qua TEST_RESET_CODE (lấy từ email/DB), test full 200; mặc định verify validation form & API 400
    const code = process.env.TEST_RESET_CODE || 'sample_valid_or_mock_code';

    await page.goto(`/reset-password?code=${encodeURIComponent(code)}`);
    await page.locator('#password').fill('NewPass@456');
    await page.locator('#password_confirmation').fill('NewPass@456');

    const [response] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/reset-password')),
      page.locator('button.btn-submit').click(),
    ]);

    const expectedStatus = Number(process.env.TEST_RESET_EXPECTED_STATUS || 400);
    expect(response.status()).toBe(expectedStatus);
  });

  test('TC_SC03_04 [KHV] - Từ chối liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn', async ({ page }) => {
    const expiredCode = process.env.TEST_EXPIRED_RESET_CODE || 'expired_invalid_reset_code';

    await page.goto(`/reset-password?code=${encodeURIComponent(expiredCode)}`);
    await page.locator('#password').fill('NewPass@456');
    await page.locator('#password_confirmation').fill('NewPass@456');

    const [response] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/reset-password')),
      page.locator('button.btn-submit').click(),
    ]);

    expect(response.status()).toBe(400);
    await expect(page.locator('.toast.error')).toBeVisible();
  });
});
