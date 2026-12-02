// @ts-check
const { expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const CACHE_FILE = path.resolve(__dirname, '../../.auth-cache.json');
const CACHE_TTL_MS = 20 * 60 * 1000;

const ACCOUNTS = {
  admin: {
    email: process.env.TEST_ADMIN_EMAIL || 'admin@example.com',
    password: process.env.TEST_ADMIN_PASSWORD || '123',
    role: 'admin',
  },
  user: {
    email: process.env.TEST_USER_EMAIL || 'user1@example.com',
    password: process.env.TEST_USER_PASSWORD || '123456',
    role: 'user',
  },
  staff: {
    email: process.env.TEST_STAFF_EMAIL || 'staff.playwright@example.com',
    password: process.env.TEST_STAFF_PASSWORD || 'Staff@123',
    role: 'staff',
  },
};

function readCacheFile() {
  try {
    if (!fs.existsSync(CACHE_FILE)) return {};
    const raw = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf-8'));
    const now = Date.now();
    const valid = {};
    for (const [k, v] of Object.entries(raw)) {
      if (v && v.token && now - (v.cachedAt || 0) < CACHE_TTL_MS) {
        valid[k] = v;
      }
    }
    return valid;
  } catch {
    return {};
  }
}

function writeCacheFile(cache) {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 2), 'utf-8');
  } catch {
    // ignore cache write error
  }
}

const tokenCache = new Map(Object.entries(readCacheFile()));

function setCachedAuth(email, auth) {
  const entry = { ...auth, cachedAt: Date.now() };
  tokenCache.set(email, entry);
  writeCacheFile(Object.fromEntries(tokenCache));
}

/**
 * Đăng nhập qua HTTP API (/api/captcha + /api/login) và cache token trong worker.
 * Yêu cầu backend bật CAPTCHA_DISABLE=true hoặc truyền TEST_CAPTCHA_CODE.
 */
async function loginByApi(request, account) {
  if (tokenCache.has(account.email)) {
    return tokenCache.get(account.email);
  }

  const capRes = await request.get('/api/captcha');
  expect(capRes.ok()).toBeTruthy();
  const capJson = await capRes.json();

  const loginRes = await request.post('/api/login', {
    data: {
      email: account.email,
      password: account.password,
      key: capJson.data.key,
      captcha: process.env.TEST_CAPTCHA_CODE || '123456',
    },
    headers: { Accept: 'application/json' },
  });

  expect(loginRes.status()).toBe(200);
  const body = await loginRes.json();
  const auth = {
    token: body.token,
    role: body.user.role,
    id: body.user.id,
    full_name: body.user.full_name,
    email: body.user.email,
  };
  setCachedAuth(account.email, auth);
  return tokenCache.get(account.email);
}

/**
 * Gắn token và user_role vào localStorage trước khi điều hướng trang.
 */
async function loginAsRole(page, request, roleOrAccount) {
  const account = typeof roleOrAccount === 'string' ? ACCOUNTS[roleOrAccount] : roleOrAccount;
  const auth = await loginByApi(request, account);

  await page.addInitScript(({ token, role }) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user_role', role);
  }, auth);

  return auth;
}

/**
 * Đảm bảo có tài khoản Staff active thông qua API Admin (không cần PHP/DB trực tiếp).
 */
async function ensureStaffAccount(request) {
  if (tokenCache.has(ACCOUNTS.staff.email)) {
    return ACCOUNTS.staff;
  }

  const adminAuth = await loginByApi(request, ACCOUNTS.admin);
  const headers = {
    Authorization: `Bearer ${adminAuth.token}`,
    Accept: 'application/json',
  };

  // 1. Kiểm tra trong danh sách users active
  const listRes = await request.get(`/api/admin/users?search=${encodeURIComponent(ACCOUNTS.staff.email)}`, {
    headers,
  });
  expect(listRes.ok()).toBeTruthy();
  const listBody = await listRes.json();
  const foundActive = (listBody.data || []).find((u) => u.email === ACCOUNTS.staff.email);
  if (foundActive) {
    return ACCOUNTS.staff;
  }

  // 2. Kiểm tra trong danh sách đã xóa mềm
  const delRes = await request.get('/api/admin/users/deleted', { headers });
  if (delRes.ok()) {
    const deletedUsers = await delRes.json();
    const foundDeleted = (deletedUsers || []).find((u) => u.email === ACCOUNTS.staff.email);
    if (foundDeleted) {
      const restoreRes = await request.patch(`/api/admin/users/${foundDeleted.id}/restore`, { headers });
      expect(restoreRes.ok()).toBeTruthy();
      return ACCOUNTS.staff;
    }
  }

  // 3. Tạo mới nếu chưa tồn tại
  const suffix = String(Date.now()).slice(-8);
  const createRes = await request.post('/api/admin/users', {
    headers,
    data: {
      username: 'staff_playwright',
      email: ACCOUNTS.staff.email,
      password: ACCOUNTS.staff.password,
      password_confirmation: ACCOUNTS.staff.password,
      full_name: 'Playwright Staff',
      phone: `09${suffix}`,
      role: 'staff',
      current_admin_password: ACCOUNTS.admin.password,
    },
  });
  expect(createRes.status()).toBe(201);
  return ACCOUNTS.staff;
}

/**
 * Đăng nhập qua giao diện /login (dùng cho SC02).
 */
async function loginViaUI(page, { email, password, captcha }) {
  await page.goto('/login');
  await page.locator('input[placeholder="NHẬP EMAIL CỦA BẠN"]').fill(email);
  await page.locator('input[placeholder="NHẬP MẬT KHẨU"]').fill(password);
  await page
    .locator('input[placeholder="Nhập các ký tự trong ảnh"]')
    .fill(captcha || process.env.TEST_CAPTCHA_CODE || '123456');
  await page.locator('button.btn-submit').click();
}

async function getActiveProductWithStock(request) {
  const res = await request.get('/api/products?per_page=30');
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  const list = body.data || body;

  for (const item of list) {
    const detailRes = await request.get(`/api/products/${item.slug}`);
    if (!detailRes.ok()) continue;
    const detail = await detailRes.json();
    const product = detail.product;
    const hasStockVariant = (product.variants || []).some((v) => v.quantity > 0);
    if (hasStockVariant) {
      return detail;
    }
  }
  throw new Error('Không tìm thấy sản phẩm active nào còn tồn kho trong DB.');
}

async function getActiveProductWithMultipleImages(request) {
  const res = await request.get('/api/products?per_page=30');
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  const list = body.data || body;

  for (const item of list) {
    const detailRes = await request.get(`/api/products/${item.slug}`);
    if (!detailRes.ok()) continue;
    const detail = await detailRes.json();
    if ((detail.images || []).length >= 2) {
      return detail;
    }
  }
  return getActiveProductWithStock(request);
}

async function getTwoActiveProductsWithStock(request) {
  const res = await request.get('/api/products?per_page=30');
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  const list = body.data || body;

  const twoProducts = [];
  for (const item of list) {
    const dRes = await request.get(`/api/products/${item.slug}`);
    if (!dRes.ok()) continue;
    const d = await dRes.json();
    const v = (d.product.variants || []).find((x) => x.quantity > 0);
    if (v) twoProducts.push({ product: d.product, variant: v });
    if (twoProducts.length === 2) break;
  }
  return twoProducts;
}

async function getActiveProductMinPrice(request, minPrice) {
  const res = await request.get('/api/products?per_page=30');
  expect(res.ok()).toBeTruthy();
  const body = await res.json();
  const list = body.data || body;

  for (const item of list) {
    const dRes = await request.get(`/api/products/${item.slug}`);
    if (!dRes.ok()) continue;
    const d = await dRes.json();
    const v = (d.product.variants || []).find((x) => x.quantity >= 1);
    const unitPrice =
      Number(d.product.sale_price > 0 ? d.product.sale_price : d.product.price) +
      Number(v?.additional_price || 0);
    if (v && unitPrice >= minPrice) {
      return { product: d.product, variant: v, unitPrice };
    }
  }
  throw new Error(`Không tìm thấy sản phẩm active có giá >= ${minPrice}`);
}

/**
 * Tạo 1 sản phẩm test qua API Admin (mặc định có 2 biến thể để giữ status='active').
 */
async function createTestProductViaApi(request, { name, price = 450000, variants }) {
  const staff = await ensureStaffAccount(request);
  const staffAuth = await loginByApi(request, staff);
  const headers = {
    Authorization: `Bearer ${staffAuth.token}`,
    Accept: 'application/json',
  };

  const catRes = await request.get('/api/admin/categories', { headers });
  expect(catRes.ok()).toBeTruthy();
  const categories = await catRes.json();
  const childCat = categories.find((c) => c.parent_id !== null);
  expect(childCat).toBeTruthy();

  const createRes = await request.post('/api/admin/products', {
    headers,
    data: {
      category_id: childCat.id,
      name,
      price,
      status: 'active',
      variants: variants || [
        { variant_attributes: { Màu: 'Đen', Size: 'L' }, quantity: 10 },
        { variant_attributes: { Màu: 'Đen', Size: 'M' }, quantity: 5 },
      ],
    },
  });
  expect(createRes.status()).toBe(201);
  const body = await createRes.json();
  return { product: body.data, headers };
}

async function deleteTestProductViaApi(request, productId, headers) {
  await request.delete(`/api/admin/products/${productId}`, { headers });
}

module.exports = {
  ACCOUNTS,
  setCachedAuth,
  loginByApi,
  loginAsRole,
  ensureStaffAccount,
  loginViaUI,
  getActiveProductWithStock,
  getActiveProductWithMultipleImages,
  getTwoActiveProductsWithStock,
  getActiveProductMinPrice,
  createTestProductViaApi,
  deleteTestProductViaApi,
};
