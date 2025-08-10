
# KodxScrims (Ready-to-run)

This is a ready-to-run Node.js Express project for KodxScrims (BGMI Scrims platform).

## Quick start (Replit or local)
1. Upload the project to Replit or your server.
2. Run `npm install` to install dependencies.
3. Create `.env` (a file is already included in this ZIP).
4. If running on Replit, click Run. If local: `node server.js`.
5. Visit `https://<your-repl-url>/`

## Default admin
- URL: `/admin-9f7c2`
- Email: `kodxscrims@gmail.com`
- Password: `KodScrims@2025`

## Notes
- The included `.env` has placeholders for EmailJS keys. Create an EmailJS account and fill them to enable contact email sending.
- On first run the app will auto-upload the QR image found in `public/images/qr.jpeg` to Cloudinary and seed 3 dummy scrims.
