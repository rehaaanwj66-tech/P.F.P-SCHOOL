# PAK FLAG SCHOOL ERP — Setup, Build & User Manual

**Institution:** PAK FLAG PUBLIC SCHOOL SALEEM KHEL MIANWALI  
**Principal:** Rehan Khan  
**Academic Session:** 2026-2027  
**Campus Phone:** +92 308 2036600  

## 1. Database & Server Setup
- Persistent SQLite database (`sql.js`) saved automatically to `./data/pakflag_erp.sqlite`.
- Automatic daily rolling JSON backups created at `./data/backups/pakflag_backup_YYYY-MM-DD.json`.
- Offline support via IndexedDB (`pakflag_erp_offline`) + Workbox Service Worker.
- First launch prompts Principal/Admin account claim (or reads `ADMIN_PASSCODE` from environment secrets).

```bash
npm install
npm run build
npm start
```

## 2. Installable PWA (Web & Mobile)
- Open the app in Chrome, Edge, or Safari and click **Install App** in the header (or **Share → Add to Home Screen** on iOS).

## 3. Android APK Build (Capacitor)
```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npm run build
npx cap add android
npx cap sync android
npx cap open android
```
Build signed/debug APK from Android Studio (`Build → Build Bundle(s) / APK(s) → Build APK(s)`).

## 4. Windows Desktop EXE Build (Electron)
```bash
npm install -D electron electron-builder
npm run build
npx electron electron/main.cjs
```
Bundle Windows installer with `npx electron-builder --win`.

## 5. Core User Manual
1. **New Admission & Students:** Enter student data once; auto-generates unique `PF-2026-XXXX` ID and syncs across Attendance, Fees, Exams, ID Cards, and Roll Number Slips.
2. **ID Cards & Roll Number Slips:** Create an exam and subject-wise date sheet in **Examinations**, then automatically generate Individual, Selected, Class-wise, or All-student PDFs.
3. **Attendance & QR Scanner:** Mark class register, trigger personalized English/Urdu parent SMS/WhatsApp alerts, or scan student ID QR codes via camera.
4. **Fee Challans & Receipts:** Generate individual/class/bulk monthly challans, collect partial or full payments, and download official PDF receipts.
5. **Backup & Restore:** Export JSON or raw `.sqlite` snapshots anytime from **Backup & Restore** to transfer school data across devices.
