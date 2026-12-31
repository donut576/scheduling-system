# 排班系統部署步驟（加進現有的 shift 環境）

前置：程式合併進 main 後，GitHub Actions 會建置兩個映像檔

- ghcr.io/donut576/scheduling-system（前端）
- ghcr.io/donut576/scheduling-system-backend（後端）
  映像檔若為私人，伺服器需先 `docker login ghcr.io`（帳號＋有 read:packages 的 token）。

## 1. 在現有 PostgreSQL 建專用資料庫（只做一次）

在伺服器上，取得專案的 backend/db 資料夾（git clone 或複製這兩個檔案：schema.sql、seed.sql）後。
dev-sample.sql 是測試假資料，正式環境不要匯入：

```bash
docker exec -i shift-postgres psql -U shift_admin -d postgres <<'SQL'
CREATE USER scheduling_app WITH PASSWORD '請換成長隨機字串';
CREATE DATABASE scheduling OWNER scheduling_app;
SQL
for f in schema seed ; do
  docker exec -i shift-postgres psql -v ON_ERROR_STOP=1 -U scheduling_app -d scheduling < backend/db/$f.sql
done
```

## 2. 環境變數

同資料夾 .env 加入：

````
SCHEDULING_DB_PASSWORD=（和上面建立使用者時同一個密碼）
SCHEDULING_JWT_SECRET=（長隨機字串，例如 openssl rand -hex 32）
SCHEDULING_PUBLIC_URL=（使用者實際開的網址，例如 https://shift-schedule.ecolab-taiwan.com.tw）
SCHEDULING_GEOCODING_API_KEY=（Google Cloud 的 pe-scheduling-api-geocoding-prod 金鑰，請直接從主控台複製貼上，不要經過信件或通訊軟體）
SCHEDULING_SMTP_HOST=（例如 smtp.office365.com）
SCHEDULING_SMTP_PORT=587
SCHEDULING_SMTP_USER=（寄件信箱帳號）
SCHEDULING_SMTP_PASS=（寄件信箱密碼，直接在伺服器上輸入）
SCHEDULING_MAIL_FROM=（寄件者，通常和 SMTP_USER 相同）```

## 3. 加入服務

- 把 docker-compose.scheduling.yml 的兩個服務貼進 docker-compose.yml 的 services 區塊
- scheduling-nginx.conf 放在 docker-compose.yml 同一個資料夾
- 總機 Nginx 加入 proxy-nginx-snippet.conf 的設定並重新載入

## 4. 啟動

```bash
docker compose up -d scheduling-backend scheduling-frontend
curl http://localhost/api/v1/health   # 經過總機時改成實際網址；看到 "db":"up" 就成功
````

## 之後更新

```bash
docker compose pull scheduling-backend scheduling-frontend
docker compose up -d scheduling-backend scheduling-frontend
```

已經在跑舊版的話：把 docker-compose.yml 裡原本的 scheduling-backend、scheduling-frontend 換成新版 docker-compose.scheduling.yml 的內容，再執行上面兩行。

資料庫有異動時，開發者會另外附一個 SQL 檔，用：
`docker exec -i shift-postgres psql -U scheduling_app -d scheduling < 檔名.sql`
（舊的 migrate-*.sql 已整併進 schema.sql，放在 backend/db/archive 只供參考，不要再執行）
