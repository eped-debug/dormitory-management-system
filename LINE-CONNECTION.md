# เชื่อมต่อ LINE OA รายหอพัก — 22 ตุลาคม 2569

เพิ่มตัวช่วยที่หน้า **ตั้งค่า → LINE OA ของหอพักนี้ → เชื่อมต่อ / ตรวจสอบ LINE OA**

โค้ดใช้งานอยู่ที่ `D:\Dorm\dormitory-system-v32` เจ้าของเพิ่มหอพักและตั้งค่าผ่านหน้าเว็บ ไม่ต้องแก้โค้ดหรือเพิ่มตัวแปร LINE ใน `.env`

## รูปแบบการทำงาน

- แต่ละหอพักใช้ OA, Messaging API Channel, LINE Login Channel และ LIFF ของตัวเอง ใช้โค้ดหน้าเว็บร่วมกันได้
- ไม่มี OA/LIFF กลางสำรอง หอพักที่ยังไม่ตั้งค่าไม่ดึงบัญชีของหออื่นมาใช้
- ระบบออก stateless channel access token อายุ 15 นาทีและขอใหม่ก่อนหมดอายุ เจ้าของไม่ต้องออกหรือต่ออายุ access token ด้วยมือ
- Channel secret ของ Messaging API เก็บแบบเข้ารหัสใน `line_oa_channels` ส่วน LINE Login secret ใช้ตรวจ LIFF ในครั้งนั้น ไม่บันทึกลงฐานข้อมูล
- ข้อมูลการตั้งค่าและหลักฐานการทดสอบแบบมีเวอร์ชันอยู่ใน `audit_logs` เดิม ไม่เพิ่มตารางหรือเปลี่ยน schema จึงยังคง 32 ตาราง และไม่ต้องรัน `db:init`
- หน้าตั้งค่าเดิมและ API สร้างหอพักไม่รับการข้ามขั้นตอนตรวจด้วยการส่ง token/secret ตรงอีกต่อไป

## สิ่งที่เจ้าของเตรียม

1. เข้าถึง OA ของหอพักใน LINE Official Account Manager และเปิด Messaging API
2. ใน LINE Developers จด Provider ID, Messaging API Channel ID และ Channel secret
3. สร้าง LINE Login Channel ภายใต้ Provider เดียวกับ Messaging API จด Channel ID และ Channel secret ของ LINE Login
4. เพิ่ม LIFF ใน LINE Login Channel เปิด scope `profile` และใช้ Endpoint URL ที่ตัวช่วยแสดง ตัวอย่าง `https://โดเมนระบบ/liff-app.html?dorm_id=1`
5. ตั้ง Linked LINE Official Account ของ LINE Login ให้ตรงกับ OA ของหอพัก และเปลี่ยน LINE Login เป็น Published เมื่อจะเปิดให้ผู้เช่าทั่วไปใช้งาน

ผู้ใช้ยังต้องดำเนินการสร้างบัญชี/Channel และอนุญาตการใช้งานบนหน้า LINE เอง ระบบนี้เป็นตัวช่วยของ Messaging API ปกติ ไม่ใช่ Module Channel/OAuth เลือก OA

## ขั้นตอนบนหน้าเว็บ (ปรับ 26 ตุลาคม 2569)

คู่มือแบ่งเป็นหน้าทีละขั้น มีปุ่มย้อนหลัง/ถัดไปและหมายเลขขั้นตอน

1. เปิด OA ใน LINE Official Account Manager → ตั้งค่า → Messaging API → เปิดใช้ Messaging API ลงทะเบียนผู้พัฒนาและสร้าง/เลือก Provider ของกิจการตามหน้าจอ LINE
2. เข้า LINE Developers เลือก Provider เดียวกัน จด Provider ID และ Messaging API Channel ID/secret
3. สร้าง LINE Login Channel แบบ Web app ภายใต้ Provider เดียวกัน จด ID/secret เชื่อม Linked OA และเปิด Published เมื่อให้ผู้เช่าทั่วไปใช้
4. เพิ่ม LIFF แบบ Full เปิด scope profile และตั้ง Endpoint URL ตามหอพักที่ตัวช่วยแสดง
5. กรอกข้อมูล 6 ช่อง ตรวจชื่อ OA ติ๊กยืนยัน แล้วบันทึก ระบบออก access token ให้เอง
6. ตั้ง Webhook ผ่านระบบ เปิด Use webhook ใน LINE Developers แล้วกลับมาตรวจให้ผ่าน
7. เพิ่มเพื่อน OA ใช้ LINE ส่วนตัวบัญชีเดียวกันส่งรหัส CONNECT และเปิด LIFF ทดสอบ แล้วกดตรวจผลให้ครบ

รหัสทดสอบมีอายุ 10 นาที ต้องส่งข้อความและเปิด LIFF ด้วยบัญชีเดียวกัน จึงตรวจได้ว่า OA กับ LINE Login ใช้ Provider ที่ให้ User ID ตรงกัน

## การดูแลหลังเชื่อมต่อ

- อ่านสถานะการตรวจครั้งล่าสุดได้ในตัวช่วย หากเปลี่ยนค่าบน LINE Console ให้กลับมาตรวจใหม่ สถานะในฐานข้อมูลไม่ใช่การเฝ้าตรวจ LINE ตลอดเวลา
- เมื่อต่ออายุ/เปลี่ยน Channel secret ใช้ตัวช่วยเดิม กรอก secret ใหม่ ตรวจและบันทึก ไม่ต้องแก้ไฟล์ระบบ
- OA / LINE Login / LIFF ที่ผูกกับหอพักหนึ่งแล้วไม่สามารถนำไปผูกซ้ำกับอีกหอพัก
- หอพักที่มีผู้เช่าแล้วไม่ให้สลับ OA หรือ LINE Login Channel ทันที เพราะ User ID และประวัติการเชื่อมต่ออาจต้องย้ายข้อมูล ต้องวางขั้นตอนย้ายบัญชีแยกต่างหาก
- OA เดิมที่เคยอ่าน LIFF จาก `.env` ต้องยืนยันผ่านตัวช่วยหนึ่งครั้งก่อนเปิด LIFF ให้ผู้เช่าอีกครั้ง ตัวแปร `LIFF_ID`, `LINE_LOGIN_CHANNEL_ID` และค่าที่ลงท้ายเลขหอพักเดิมจะไม่ถูกอ่านเป็นค่าการเชื่อมต่ออีก
- `BASE_URL` เป็นโดเมนของการติดตั้งระบบ ไม่ใช่ OA กลาง ตั้งครั้งแรกโดยผู้ติดตั้ง ควรใช้ HTTPS และโดเมนคงที่สำหรับส่งมอบ หากเปลี่ยนโดเมน ngrok ต้องปรับ BASE_URL และ LIFF Endpoint URL แล้วตรวจใหม่

## API และไฟล์สำหรับผู้พัฒนา

| วิธี | เส้นทาง | หน้าที่ |
|---|---|---|
| GET | /api/dormitories/:dormId/line-connection | สถานะและข้อมูลสาธารณะของการเชื่อมต่อ ไม่มี secret |
| POST | /api/dormitories/:dormId/line-connection/preview | ตรวจ Channel และ LIFF กับ LINE |
| PUT | /api/dormitories/:dormId/line-connection | บันทึกพร้อมผลตรวจและคำยืนยัน OA |
| POST | /api/dormitories/:dormId/line-connection/webhook | ตั้ง Webhook หลังตรวจ URL เดิม |
| POST | /api/dormitories/:dormId/line-connection/webhook-check | ตรวจ URL, Use webhook และการติดต่อ |
| POST | /api/dormitories/:dormId/line-connection/challenge | สร้างรหัสทดสอบมือถือ |
| POST | /api/liff/connection-proof | ยืนยันบัญชีฝั่ง LIFF ด้วย LINE token |

หกเส้นทางแรกจำกัดเฉพาะเจ้าของหอพักนั้น เส้นทางสุดท้ายตรวจ LINE token ให้ตรง LINE Login Channel ของหอพักและตรวจรหัสทดสอบ

- Backend: `src/services/line-connection.service.js`, `line-platform.service.js`, `src/models/line-connection.model.js` พร้อม controller/routes
- Owner frontend: `public/js/line-connection.js`, `public/css/line-connection.css`
- LIFF frontend: `public/liff-app.html`, `public/js/liff-features.js` เพิ่มหน้าทดสอบการเชื่อมต่อผ่านลิงก์ `connection_test`
- ข้อมูลประกอบการเชื่อมต่อเก็บใน audit เป็นเหตุการณ์ `line.connection.*` หลักฐานจาก LINE บันทึกเป็น system event ไม่อ้างว่าเจ้าหน้าที่เป็นผู้ส่งเอง

## ผลทดสอบเดิม 22 ตุลาคม 2569

ผลรอบล่าสุดอยู่ใน [REFINEMENTS-20261026.md](REFINEMENTS-20261026.md)

ทดสอบ API/ฐานข้อมูลจำลองผ่าน 163 จุด รวมกรณีสองหอพักใช้ OA/LIFF ต่างกัน, token ข้ามหอพักถูกปฏิเสธ, ไม่ใช้ค่ากลาง, secret ไม่ปรากฏใน response/audit, รูปแบบผลตรวจที่บันทึกถูกแก้ไข, การยืนยันชื่อ OA, Webhook เดิม, Use webhook ปิด, User ID ไม่ตรงกัน, รหัสหมดอายุ และสถานะพร้อมถูกยกเลิกเมื่อ Webhook ตรวจไม่ผ่าน

ทดสอบหน้าจอเดิม 29 จุด ตัวช่วยเชื่อมต่อ 14 จุด และการบันทึกมิเตอร์เดิม 8 กรณี ตรวจเส้นทาง API 82 เส้นทางและรูปแบบไฟล์ด้วย Prettier

ชุดทดสอบใช้ PGlite และจำลองคำตอบจาก LINE ทั้งหมด ไม่ติดต่อฐานข้อมูลหอพักจริง ไม่เปลี่ยน Webhook บนบัญชีจริง และไม่ส่งข้อความ LINE จริง การทดสอบกับ OA และมือถือของเจ้าของต้องทำผ่านตัวช่วยหลังรีสตาร์ตระบบ

## เอกสาร LINE ที่ใช้

- [เริ่มใช้งาน Messaging API](https://developers.line.biz/en/docs/messaging-api/getting-started/)
- [Stateless channel access token](https://developers.line.biz/en/docs/basics/channel-access-token/)
- [LIFF Server API](https://developers.line.biz/en/reference/liff-server/)
- [การตรวจ Webhook](https://developers.line.biz/en/docs/messaging-api/verify-webhook-url/)
