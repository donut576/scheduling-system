import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT || 3000),
  databaseUrl: process.env.DATABASE_URL || '',
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  // 簽發 token 用的密鑰；正式環境必須換成長隨機字串
  jwtSecret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  tokenTtlSec: Number(process.env.TOKEN_TTL_SEC || 7200),
  // 暫時固定登入：只有明確設為 true 才啟用，預設關閉
  enableDevLogin: process.env.ENABLE_DEV_LOGIN === 'true',

    // 忘記密碼寄信：信裡的連結指向前端網址；連結有效分鐘數；同一位員工兩次申請的最短間隔（秒）
  frontendUrl: (process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  resetTokenTtlMin: Number(process.env.RESET_TOKEN_TTL_MIN || 30),
  resetRequestIntervalSec: Number(process.env.RESET_REQUEST_INTERVAL_SEC || 300),
  // 客戶地址定位（Google Geocoding）。金鑰只放後端，並限制成後端伺服器的 IP；沒設定時不會呼叫 Google，客戶座標維持「待定位」。
  googleGeocodingKey: process.env.GOOGLE_GEOCODING_API_KEY || '',
  // 每月用量上限（Google 每月前 10,000 次免費，預設留一些緩衝）。Geocoding 在後端計數；地圖載入由前端載入前向後端登記
  geocodeMonthlyLimit: Number(process.env.GEOCODE_MONTHLY_LIMIT || 9000),
  mapLoadMonthlyLimit: Number(process.env.MAP_LOAD_MONTHLY_LIMIT || 9000),
  // 排程重新查詢最多只用到上限的這個比例，其餘留給「新增／修改客戶地址」即時查詢
  geocodeRefreshShare: Number(process.env.GEOCODE_REFRESH_SHARE || 0.7),
  // Google 條款：經緯度最多暫存 30 天；到期前幾天開始重新查詢
  geocodeTtlDays: Number(process.env.GEOCODE_TTL_DAYS || 30),
  geocodeRefreshAheadDays: Number(process.env.GEOCODE_REFRESH_AHEAD_DAYS || 5),
  // 排程開關與間隔（小時）；單機執行，多台後端同時跑時請只開其中一台
  geocodeJobEnabled: process.env.GEOCODE_JOB_ENABLED !== 'false',
  geocodeJobIntervalHours: Number(process.env.GEOCODE_JOB_INTERVAL_HOURS || 6),
  // 客戶通知信：預設不寄（只寄員工）；要開放時設 CUSTOMER_MAIL_ENABLED=true
  customerMailEnabled: process.env.CUSTOMER_MAIL_ENABLED === 'true',
  // 寄信（SMTP）。沒設定 SMTP_HOST 時不會真的寄，只把信件內容印在後端終端機（開發用）
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || process.env.SMTP_USER || 'no-reply@example.com',
  },
};
