# ALZOZ Orders API

API بسيطة لإدارة أوردرات متجر الزوز (حفر ليزر وطباعة سبليميشن).
مكتوبة بـ Node.js + Express، وبشتغل على SQLite محليًا وعلى Postgres على السيرفر.

## التشغيل المحلي

```bash
npm install      # أول مرة بس
npm run seed     # يحط بيانات تجريبية (بيمسح أي داتا قديمة، محلي بس)
ADMIN_TOKEN=test npm start   # السيرفر بيشتغل على http://localhost:3000
```

`npm run smoke` بيشغل السيرفر على داتا بيز مؤقتة ويجرب كل الـ endpoints ويطبع النتيجة.
`npm run test:e2e` بيختبر الفورم الحقيقي في المتصفح (محتاج المتجر شغال على 8099 والـAPI على 3000).

## متغيرات البيئة

| المتغير | معناه |
|---------|-------|
| `DATABASE_URL` | لينك Postgres. لو فاضي، بيستخدم ملف `alzoz.db` محلي. |
| `ADMIN_TOKEN` | كلمة سر لوحة الإدارة وكل endpoints الإدارة. لازم تتظبط على السيرفر. |
| `ALLOWED_ORIGINS` | الصفحات المسموح لها تنادي الـAPI من المتصفح، مفصولة بفاصلة. |
| `PORT` | بورت السيرفر (Render بيظبطه لوحده). |

## الملفات

```
schema.sql          جداول الداتا بيز (SQLite)
schema.pg.sql       نفس الجداول لـPostgres
src/db.js           بيفتح الداتا بيز (Postgres أو SQLite) وبيعمل الجداول
src/app.js          كل الـ endpoints
src/validate.js     التحقق من البيانات وحالات الأوردر
src/time.js         الوقت بتوقيت القاهرة
src/admin-page.js   صفحة الأوردرات /admin
src/server.js       بيشغل السيرفر
seed.js             بيانات تجريبية (محلي بس)
smoke-test.js       اختبار سريع للسيرفر
render.yaml         إعداد النشر على Render
.github/workflows/keepalive.yml  ping كل 10 دقايق عشان السيرفر مينامش
```

## حالة الأوردر

```
new  ->  in_progress  ->  ready  ->  delivered
```

وأي مرحلة قبل `delivered` ينفع تتحول لـ `cancelled`.
بعد `delivered` أو `cancelled` مفيش أي تغيير.
كل تغيير بيتسجل في جدول `order_events`، فالأوردر ليه تاريخ.

## الـ Endpoints

| Method | Path | مين يقدر ينادي | بيعمل إيه |
|--------|------|----------------|-----------|
| GET | `/health` | أي حد | يتأكد إن السيرفر شغال |
| POST | `/api/store/orders` | فورم المتجر (بدون توكن) | يستقبل أوردر من العميل |
| GET | `/admin` | أي حد (بس محتاج التوكن جوه الصفحة) | صفحة الأوردرات |
| POST | `/api/customers` | إدارة (توكن) | يضيف عميل |
| GET | `/api/customers` | إدارة (توكن) | كل العملاء (`?q=` بحث، `?limit=`) |
| GET | `/api/customers/:id` | إدارة (توكن) | عميل واحد + أوردراته |
| POST | `/api/orders` | إدارة (توكن) | يضيف أوردر لعميل |
| GET | `/api/orders` | إدارة (توكن) | كل الأوردرات (`?status=` `?customer_id=` `?limit=`) |
| GET | `/api/orders/:id` | إدارة (توكن) | أوردر واحد + تاريخ الحالة |
| PATCH | `/api/orders/:id/status` | إدارة (توكن) | يغيّر حالة الأوردر |
| GET | `/api/summary/daily` | إدارة (توكن) | ملخص يوم: عدد وفلوس كل حالة (`?date=2026-12-17`) |

التوكن بيتبعت في الهيدر `x-admin-token`، أو في اللينك `?token=` (لصفحة `/admin` بس).

## أمثلة curl

كل الأمثلة دي شغالة زي ما هي والسيرفر شغال على البورت 3000، ومعاك `ADMIN_TOKEN=test`.
على ويندوز في PowerShell اكتب `curl.exe` بدل `curl`.

### 1. السيرفر شغال؟

```bash
curl http://localhost:3000/health
```

### 2. أوردر من فورم المتجر (بدون توكن)

ده اللي فورم المتجر بيبعته لما العميل يدوس «ابعت الطلب على واتساب»:

```bash
curl -X POST http://localhost:3000/api/store/orders \
  -H "Content-Type: application/json" \
  -d '{"name":"محمد علي","phone":"01099887766","product":"مج مطبوع","quantity":"2","details":"المنتج: مج مطبوع\nالاسم: محمد علي\nالموبايل: 01099887766","page":"/"}'
```

الرد (201):

```json
{"ok":true,"order_id":1,"reference":"ALZ-1"}
```

لو نفس الموبايل طلب تاني، بيتحط على نفس العميل ومش بيتعمل عميل مكرر.
`product` أو `details` لازم واحد منهم على الأقل، وإلا بيرجع 400.

### 3. إضافة عميل (إدارة)

```bash
curl -X POST http://localhost:3000/api/customers \
  -H "Content-Type: application/json" -H "x-admin-token: test" \
  -d '{"name":"ياسمين طارق","phone":"01099887766","address":"المعادي، القاهرة"}'
```

الرد (201) فيه بيانات العميل. لو نفس الموبايل متسجل قبل كده بيرجع 409، ولو الموبايل مش مصري صح بيرجع 400.

### 4. كل العملاء، أو بحث

```bash
curl -G "http://localhost:3000/api/customers" -H "x-admin-token: test" --data-urlencode "q=أحمد" -d "limit=20"
```

كلمة عربي جوه اللينك لازم تتحول (encode) عشان كده بنستخدم `--data-urlencode`.
البحث بيشتغل بالاسم أو بالموبايل.

### 5. عميل واحد + أوردراته

```bash
curl -H "x-admin-token: test" http://localhost:3000/api/customers/1
```

### 6. إضافة أوردر

```bash
curl -X POST http://localhost:3000/api/orders \
  -H "Content-Type: application/json" -H "x-admin-token: test" \
  -d '{"customer_id":1,"title":"مج سيراميك مطبوع \"Happy Birthday\"","quantity":2,"unit_price":550,"notes":"هدية عيد ميلاد"}'
```

الرد (201) فيه `total` محسوب (2 × 550 = 1100) والحالة `new`.

### 7. أوردرات بحالة معينة

```bash
curl -H "x-admin-token: test" "http://localhost:3000/api/orders?status=new"
```

### 8. أوردر واحد

```bash
curl -H "x-admin-token: test" http://localhost:3000/api/orders/1
```

### 9. تغيير الحالة

```bash
curl -X PATCH http://localhost:3000/api/orders/8/status \
  -H "Content-Type: application/json" -H "x-admin-token: test" \
  -d '{"status":"in_progress"}'
```

الأوردر رقم 8 في الداتا التجريبية لسه `new`، فالرد بيرجع 200 والحالة بقت `in_progress`.
لو الانتقال مش مسموح (مثلاً من `in_progress` لـ `delivered`) بيرجع 409 مع رسالة فيها الحالات المسموحة.

### 10. ملخص اليوم

```bash
curl -H "x-admin-token: test" http://localhost:3000/api/summary/daily
curl -H "x-admin-token: test" "http://localhost:3000/api/summary/daily?date=2026-12-16"
```

### 11. صفحة الأوردرات

افتح في المتصفح:

```
http://localhost:3000/admin?token=test
```

فيها كل الأوردرات، فلتر بالحالة، ولينك واتساب على رقم كل عميل.

## النشر (Render + Neon)

- **السيرفر:** Render، web service مجاني (`render.yaml` فيه الإعداد). بيصحى ويتنوّم بعد 15 دقيقة سكوت، و`keepalive.yml` بينبّهه كل 10 دقايق عشان يفضل صاحي.
- **الداتا:** Neon، Postgres مجاني. ليه؟ لأن Render المجاني مالوش disk دائم، وPostgres المجاني بتاعه بيتمسح بعد 30 يوم.
- خطوات النشر: حط الكود على GitHub → Render New Web Service → اختار الريبو → `npm ci --omit=dev` و`npm start` → ضيف `DATABASE_URL` و`ADMIN_TOKEN` و`ALLOWED_ORIGINS` في Environment → Deploy.

## حاجات لازم تعرفها

- الأسعار بالجنيه المصري وبأرقام صحيحة، مفيش كسور (`550` مش `550.00`).
- كل الأوقات بتوقيت القاهرة، مش UTC.
- وقت الخطأ بيرجع JSON بالشكل ده مع كود HTTP مناسب:

```json
{"error":{"message":"phone must be an Egyptian mobile number like 01012345678","field":"phone"}}
```

- `npm run seed` بيمسح كل العملاء والأوردرات الأول، ومش بيشتغل خالص على Postgres أو `NODE_ENV=production`.
- ملف الداتا المحلي اسمه `alzoz.db` وجنبه في `.gitignore`.
- الداتا التجريبية: 5 عملاء و9 أوردرات (مج، ترمس، صندوق خشب، درع أكريليك، تيشيرت).
- الـAPI بيسمح للمتصفح ينادي عليه من `ALLOWED_ORIGINS` بس (المتجر)، وأي موقع تاني بيترفض.
- `/api/store/orders` محدود بـ15 طلب كل 10 دقايق من نفس العنوان، عشان محدش يغرق السيرفر.

## لو حصلت مشكلة

- `EADDRINUSE`: البورت 3000 مشغول. شغل `PORT=3001 npm start`.
- خطأ في `better-sqlite3`: امسح `node_modules` وشغل `npm install` تاني.
- 401 على أي endpoint إدارة: التوكن مش مظبوط أو `ADMIN_TOKEN` مش متظبط على السيرفر.
