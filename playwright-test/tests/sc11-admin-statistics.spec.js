// @ts-check
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const { ensureStaffAccount, loginByApi, loginAsRole } = require('./helpers/auth');

test.describe('2.3.3.2. Chức năng thống kê báo cáo (SC11)', () => {
  test('TC_SC11_01 [HV] - Hiển thị đầy đủ số liệu tổng quan trên Dashboard của Admin', async ({ page, request }) => {
    await loginAsRole(page, request, 'admin');
    await page.goto('/admin/thong-ke-bao-cao');

    const kpiCards = page.locator('.kpi-grid .kpi-card');
    await expect(kpiCards).toHaveCount(4);
    await expect(page.locator('.kpi-card.revenue')).toContainText('Doanh Thu');
    await expect(page.locator('.kpi-card.orders')).toContainText('Đơn Hàng');
    await expect(page.locator('.kpi-card.customers')).toContainText('Khách Mua Hàng');
    await expect(page.locator('.kpi-card.avg-order')).toContainText('TB Đơn Hàng');

    const canvases = page.locator('.charts-grid-top canvas');
    await expect(canvases.first()).toBeVisible();
    expect(await canvases.count()).toBeGreaterThanOrEqual(1);
  });

  test('TC_SC11_02 [HV] - Xuất và tải xuống file báo cáo kinh doanh PDF', async ({ page, request }) => {
    await loginAsRole(page, request, 'admin');
    await page.goto('/admin/thong-ke-bao-cao');
    await expect(page.locator('.kpi-grid')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.locator('button.btn-export').click();
    const download = await downloadPromise;

    const filename = download.suggestedFilename();
    expect(filename).toMatch(/^Bao_Cao_.+_\d{4}-\d{2}-\d{2}\.pdf$/);

    const filePath = await download.path();
    expect(filePath).toBeTruthy();
    const stats = fs.statSync(filePath);
    expect(stats.size).toBeGreaterThan(0);
  });

  test('TC_SC11_03 [KHV] - Ngăn chặn nhân viên truy cập trang thống kê và báo cáo của Admin', async ({ page, request }) => {
    const staff = await ensureStaffAccount(request);
    const staffAuth = await loginByApi(request, staff);
    await loginAsRole(page, request, staff);

    await page.goto('/admin/thong-ke-bao-cao');
    await page.waitForURL((url) => url.pathname === '/admin');

    const sidebarText = await page.locator('.admin-sidebar .sidebar-nav').innerText();
    expect(sidebarText).not.toContain('Thống kê báo cáo');

    const apiRes = await request.get('/api/admin/statistics/overview', {
      headers: {
        Authorization: `Bearer ${staffAuth.token}`,
        Accept: 'application/json',
      },
    });
    expect(apiRes.status()).toBe(403);
  });
});
