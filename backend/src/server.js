import { createApp } from './app.js';
import { config } from './config.js';
import { startLicenseExpiryJob } from './services/licenseExpiry.js';
import { startDailyMailJob } from './services/mailDigest.js';
import { startGeocodeJob } from './services/geocodeJob.js';
import { startRecurrenceRenewalJob } from './services/recurrenceRenewal.js';

createApp().listen(config.port, () => {
  console.log(`後端已啟動：http://localhost:${config.port}/api/v1/health`);
  // 證照到期通知（每 6 小時檢查一次）；不想跑時設 LICENSE_JOB_ENABLED=false
  if (process.env.LICENSE_JOB_ENABLED !== 'false') startLicenseExpiryJob();
  // 每日合併寄信（每分鐘檢查是否到各主任的發送時間）；不想跑時設 MAIL_JOB_ENABLED=false
  if (process.env.MAIL_JOB_ENABLED !== 'false') startDailyMailJob();
  // 客戶地址定位：到期前重新查詢座標、補查待定位（沒設 GOOGLE_GEOCODING_API_KEY 時不會啟動）
  startGeocodeJob();
  // 「永不結束」循環任務自動延續（每天檢查一次）；不想跑時設 RECURRENCE_JOB_ENABLED=false
  if (process.env.RECURRENCE_JOB_ENABLED !== 'false') startRecurrenceRenewalJob();
});
