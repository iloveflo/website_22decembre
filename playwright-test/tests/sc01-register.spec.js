// @ts-check
const { test, expect } = require('@playwright/test');

test.describe('2.3.1.1. Chức năng đăng ký tài khoản (SC01)', () => {
  test('TC_SC01_01 [HV] - Đăng ký tài khoản mới với toàn bộ thông tin hợp lệ', async ({ page }) => {
    const suffix = Date.now();
    const username = `newuser_${suffix}`;
    const email = `newuser_${suffix}@test.com`;
    const phone = `09${String(suffix).slice(-8)}`;

    await page.goto('/register');

    await page.locator('input[placeholder="Nhập username"]').fill(username);
    await page.locator('input[placeholder="Nhập email"]').fill(email);
    await page.locator('input[placeholder="Tối thiểu 8 ký tự"]').fill('Test@123');
    await page.locator('input[placeholder="Nhập lại mật khẩu"]').fill('Test@123');
    await page.locator('input[placeholder="Nhập họ tên đầy đủ"]').fill('Nguyễn Văn Test');
    await page.locator('input[placeholder="VD: 0912345678 (10 số)"]').fill(phone);
    await page.locator('input[placeholder="Nhập địa chỉ"]').fill('Hà Nội');

    const [registerRes] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/register')),
      page.locator('button.btn-register').click(),
    ]);

    expect(registerRes.status()).toBe(201);
    const body = await registerRes.json();
    expect(body.user.role).toBe('user');
    expect(body.user.email).toBe(email);

    const swalTitle = page.locator('.swal2-title');
    await expect(swalTitle).toBeVisible();
    await expect(swalTitle).toHaveText('Đăng ký thành công!');

    await page.locator('button.swal2-confirm').click();
    await expect(page).toHaveURL(/\/login$/);
  });

  test('TC_SC01_02 [KHV] - Từ chối đăng ký bằng email đã tồn tại', async ({ page }) => {
    const suffix = Date.now();
    const phone = `09${String(suffix).slice(-8)}`;

    await page.goto('/register');

    await page.locator('input[placeholder="Nhập username"]').fill(`userdup_${suffix}`);
    await page.locator('input[placeholder="Nhập email"]').fill('admin@example.com');
    await page.locator('input[placeholder="Tối thiểu 8 ký tự"]').fill('Test@123');
    await page.locator('input[placeholder="Nhập lại mật khẩu"]').fill('Test@123');
    await page.locator('input[placeholder="Nhập họ tên đầy đủ"]').fill('Trần Văn B');
    await page.locator('input[placeholder="VD: 0912345678 (10 số)"]').fill(phone);

    const [response] = await Promise.all([
      page.waitForResponse((res) => res.url().includes('/api/register')),
      page.locator('button.btn-register').click(),
    ]);

    expect(response.status()).toBe(422);
    const swalHtml = page.locator('.swal2-html-container');
    await expect(swalHtml).toContainText('Username hoặc email đã tồn tại, hoặc thông tin không hợp lệ.');
    await expect(page).toHaveURL(/\/register$/);
  });

  test('TC_SC01_03 [KHV] - Kiểm tra giới hạn độ dài mật khẩu tối thiểu 8 ký tự', async ({ page }) => {
    await page.goto('/register');

    await page.locator('input[placeholder="Nhập username"]').fill('shortpass');
    await page.locator('input[placeholder="Nhập email"]').fill('short@test.com');
    await page.locator('input[placeholder="Tối thiểu 8 ký tự"]').fill('12345');
    await page.locator('input[placeholder="Nhập lại mật khẩu"]').fill('12345');
    await page.locator('input[placeholder="Nhập họ tên đầy đủ"]').fill('Lê Văn C');
    await page.locator('input[placeholder="VD: 0912345678 (10 số)"]').fill('0901234569');

    await page.locator('button.btn-register').click();

    const passwordInput = page.locator('input[placeholder="Tối thiểu 8 ký tự"]');
    const isTooShort = await passwordInput.evaluate((el) => el.validity.tooShort);
    expect(isTooShort).toBe(true);
    await expect(page).toHaveURL(/\/register$/);
  });

  test('TC_SC01_04 [KHV] - Kiểm tra điều kiện hai trường mật khẩu phải khớp nhau', async ({ page }) => {
    await page.goto('/register');

    await page.locator('input[placeholder="Nhập username"]').fill('mismatch');
    await page.locator('input[placeholder="Nhập email"]').fill('mismatch@test.com');
    await page.locator('input[placeholder="Tối thiểu 8 ký tự"]').fill('Test@123');
    await page.locator('input[placeholder="Nhập lại mật khẩu"]').fill('Test@456');
    await page.locator('input[placeholder="Nhập họ tên đầy đủ"]').fill('Phạm Văn D');
    await page.locator('input[placeholder="VD: 0912345678 (10 số)"]').fill('0901234570');

    await page.locator('button.btn-register').click();

    await expect(page.locator('.swal2-title')).toHaveText('Vui lòng kiểm tra lại');
    await expect(page.locator('.swal2-html-container')).toContainText('Password xác nhận không khớp');
    await expect(page).toHaveURL(/\/register$/);
  });
});
