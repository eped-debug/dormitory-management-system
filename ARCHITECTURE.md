# โครงสร้างโปรเจกต์ Node.js

แยกโค้ดตามหน้าที่และกลุ่มงาน โดยรักษา API เดิม 74 เส้นทางและฐานข้อมูลเดิม 32 ตาราง การเปิดระบบยังใช้ `npm start` ตามเดิม

```text
dormitory-system-v32/
├── src/
│   ├── config/          # .env, การเชื่อมต่อฐานข้อมูล, LINE และรายการสิทธิ์
│   ├── routes/          # URL, HTTP method และ middleware ของแต่ละงาน
│   ├── controllers/     # รับ request และส่ง response
│   ├── services/        # กฎและลำดับการทำงานของระบบ
│   ├── models/          # SQL และการเข้าถึง PostgreSQL
│   ├── middlewares/     # ตรวจสิทธิ์, LINE token, รอบเดือน และข้อผิดพลาด
│   ├── utils/           # เข้ารหัส, JWT, PromptPay, ไฟล์แนบ และวันที่
│   └── app.js           # ประกอบ Express โดยไม่เปิดพอร์ตเอง
├── scripts/
│   └── init-database.js # สร้างฐานข้อมูลว่างตาม schema ที่กำหนด
├── public/              # หน้าจอเจ้าของและ LIFF เดิม
├── tests/               # API, โครงสร้าง และกรณีมิเตอร์ที่เคยผิดพลาด
├── .env                 # ค่าของเครื่องนี้และคีย์ลับ
├── .prettierrc.json      # รูปแบบโค้ดที่ใช้ร่วมกัน
├── package.json
├── db-init.js           # จุดเรียกเดิมสำหรับ npm run db:init
└── server.js            # เปิดเซิร์ฟเวอร์ งานตามเวลา และปิดการเชื่อมต่อ
```

## เส้นทางการทำงาน

```text
Request → middleware → route → controller → service → model → PostgreSQL
                                           ↓
Response ← controller ← ผลลัพธ์หรือข้อผิดพลาด
```

Controller ส่งเฉพาะข้อมูลที่ service ต้องใช้ เช่น input, params, query, actor และรหัสหอพัก ส่วน service คืนผลลัพธ์ให้ controller จัด HTTP response จึงเรียกทดสอบ service ได้โดยไม่ต้องสร้าง Express request/response

## ควรแก้ไฟล์ไหน

| งาน | ไฟล์หลัก |
|---|---|
| ตั้งค่า .env และตำแหน่งโปรเจกต์ | src/config/env.js |
| การเชื่อมต่อ PostgreSQL | src/config/database.js |
| ตรวจสิทธิ์เจ้าของ/เจ้าหน้าที่ | src/middlewares/authorize-dorm.js |
| ตรวจตัวตน LINE | src/middlewares/liff-auth.js และ src/services/line-identity.service.js |
| ลงทะเบียนผู้เช่าและหน้า LIFF | src/services/liff.service.js |
| ยืนยันหรือแก้มิเตอร์ | src/services/meter.service.js และ src/models/meter.model.js |
| สร้างใบแจ้งหนี้และค่าปรับ | src/services/billing.service.js และ billing-policy.service.js |
| ส่ง LINE และงานในคิว | src/services/notification.service.js |
| ตรวจสลิป | src/services/payment.service.js |
| นัดหมายและสถานะซ่อม | src/services/repair.service.js |
| ห้องพักและประเภทห้อง | src/services/room.service.js และ room-type.service.js |
| หน้าจอและข้อความบนเว็บ | public/js/ และ public/*.html |

แต่ละกลุ่มมี routes, controllers, services และ models ชื่อตรงกัน ตัวอย่าง PUT /api/meters/:readingId/review อยู่ใน meter.routes.js → meter.controller.js → meter.service.js → meter.model.js

## กติกาเพิ่มฟังก์ชัน

1. เพิ่ม SQL ใน model โดยใช้ parameter เช่น $1, $2
2. เพิ่มกฎการทำงานและ transaction ใน service
3. ผูก service กับ controller และเพิ่ม URL ใน route
4. ตรวจสิทธิ์ที่ middleware และเพิ่มกรณีทดสอบ
5. รัน npm test และ npm run format:check

## คำสั่ง

```sh
npm ci
npm start
npm test
npm run test:architecture
npm run test:meters
npm run format
npm run format:check
```

ชุดทดสอบใช้ PostgreSQL แบบแยกในหน่วยความจำ (PGlite), จำลอง LINE API และจำลองการเขียนไฟล์แนบ ไม่อ่านฐานข้อมูลใช้งานจริง งานตามเวลาจะเริ่มเมื่อเปิดผ่าน server.js เท่านั้น

การจัดโครงสร้างครั้งนี้ไม่ต้องรัน db:init กับฐานข้อมูลเดิม ไม่เปลี่ยน schema, .env หรือไฟล์แนบที่มีอยู่ และไม่ยืนยันการส่งข้อความ LINE จริงแทนการทดสอบด้วยบัญชีที่ตั้งค่าไว้
