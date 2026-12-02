// @ts-check
const { test, expect } = require('@playwright/test');
const { ACCOUNTS } = require('./helpers/auth');

test.describe('2.3.1.2. Giới hạn đăng nhập (SC02 - chạy cuối để tránh 429 cho các suite khác)', () => {
  test('TC_SC02_04 [KHV] - Giới hạn đăng nhập khi gửi quá 5 lần trong 1 phút (throttle:5,1)', async ({ request }) => {
    const captchaCode = process.env.TEST_CAPTCHA_CODE || '123456';
    const statuses = [];

    for (let i = 0; i < 6; i++) {
      const capRes = await request.get('/api/captcha');
      const capJson = await capRes.json();
      const res = await request.post('/api/login', {
        data: {
          email: ACCOUNTS.user.email,
          password: 'mat_khau_sai',
          key: capJson.data.key,
          captcha: captchaCode,
        },
        headers: { Accept: 'application/json' },
      });
      statuses.push(res.status());
    }

    expect(statuses[5]).toBe(429);
  });
});
