/**
 KodxScrims - minimal ready-to-run Node.js Express app
*/
require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const bodyParser = require('body-parser');
const path = require('path');
const multer = require('multer');
const cloudinary = require('cloudinary').v2;
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

// Cloudinary config
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Mongoose setup
mongoose.set('strictQuery', true);
if (!process.env.MONGO_URI) {
  console.error('❌ MONGO_URI is required in .env');
  process.exit(1);
}
mongoose.connect(process.env.MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(()=> console.log('✅ Connected to MongoDB'))
  .catch(err => { console.error('❌ MongoDB error:', err.message); process.exit(1); });

// Schemas
const Admin = mongoose.model('Admin', new mongoose.Schema({ email: String, password: String }));
const Scrim = mongoose.model('Scrim', new mongoose.Schema({
  title: String, description: String, fee: Number, prize: Number,
  startAt: Date, bannerUrl: String, createdAt: { type: Date, default: Date.now }
}));
const Participant = mongoose.model('Participant', new mongoose.Schema({
  scrimId: { type: mongoose.Schema.Types.ObjectId, ref: 'Scrim' },
  teamName: String, bgmiId: String, upiTxn: String, proofUrl: String,
  status: { type: String, enum: ['pending','approved','rejected'], default: 'pending' },
  createdAt: { type: Date, default: Date.now }
}));
const Contact = mongoose.model('Contact', new mongoose.Schema({
  name: String, email: String, message: String, createdAt: { type: Date, default: Date.now }
}));

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Middlewares
app.use(bodyParser.urlencoded({ extended: true, limit: '10mb' }));
app.use(bodyParser.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'kodxsecret2025',
  resave: true,
  saveUninitialized: true,
  store: MongoStore.create({ mongoUrl: process.env.MONGO_URI, touchAfter: 24*3600, ttl: 24*60*60 }),
  cookie: { secure: false, httpOnly: false, maxAge: 1000*60*60*24, sameSite: 'lax' },
  name: 'kodx-session'
}));

// Multer
const upload = multer({ dest: 'uploads/' });

// Seed function
async function seedInitial() {
  const adminEmail = process.env.ADMIN_EMAIL || 'kodxscrims@gmail.com';
  const adminPass = process.env.ADMIN_PASSWORD || 'KodScrims@2025';
  if (!await Admin.findOne({ email: adminEmail })) {
    await Admin.create({ email: adminEmail, password: adminPass });
    console.log('Admin seeded:', adminEmail);
  }
  if (await Scrim.countDocuments() === 0) {
    const now = new Date();
    const scrims = [
      { title: 'BGMI Elite Scrim', description: 'Intense 4v4 open scrim', fee: 50, prize: 500, startAt: new Date(now.getTime() + 86400000) },
      { title: 'BGMI Pro League', description: 'Competitive 4v4 ladder', fee: 100, prize: 1000, startAt: new Date(now.getTime() + 3*86400000) },
      { title: 'BGMI Night Battle', description: 'Late-night 4v4 fun', fee: 75, prize: 750, startAt: new Date(now.getTime() + 5*86400000) }
    ];
    for (let s of scrims) {
      await Scrim.create({ ...s, bannerUrl: '/images/default-banner.jpg' });
    }
    console.log('Dummy scrims seeded');
  }
  const qrMarker = path.join(__dirname, 'data', 'qr_uploaded.txt');
  if (!fs.existsSync(path.join(__dirname, 'data'))) fs.mkdirSync(path.join(__dirname, 'data'));
  if (!fs.existsSync(qrMarker)) {
    const localQr = path.join(__dirname, 'public', 'images', 'qr.jpeg');
    if (fs.existsSync(localQr)) {
      try {
        const res = await cloudinary.uploader.upload(localQr, { folder: 'kodxscrims' });
        fs.writeFileSync(qrMarker, res.secure_url, 'utf8');
        console.log('QR uploaded to Cloudinary:', res.secure_url);
      } catch (e) { console.error('QR upload failed:', e.message); }
    }
  }
}

// Routes
app.get('/', async (req, res) => {
  const scrims = await Scrim.find().sort({ startAt: 1 }).lean();
  let qrUrl = null;
  const qrMarker = path.join(__dirname, 'data', 'qr_uploaded.txt');
  if (fs.existsSync(qrMarker)) qrUrl = fs.readFileSync(qrMarker, 'utf8');
  res.render('index', { scrims, upiId: process.env.UPI_ID || 'zaid62064@ybl', qrUrl });
});

app.get('/scrim/:id', async (req, res) => {
  const scrim = await Scrim.findById(req.params.id).lean();
  if (!scrim) return res.status(404).send('Not found');
  let qrUrl = null;
  const qrMarker = path.join(__dirname, 'data', 'qr_uploaded.txt');
  if (fs.existsSync(qrMarker)) qrUrl = fs.readFileSync(qrMarker, 'utf8');
  res.render('scrim', { scrim, upiId: process.env.UPI_ID || 'zaid62064@ybl', qrUrl });
});

// ✅ Fixed join route to always handle image uploads correctly
app.post('/scrim/:id/join', upload.single('proof'), async (req, res) => {
  const scrim = await Scrim.findById(req.params.id);
  if (!scrim) return res.redirect('/');
  const { teamName, bgmiId, upiTxn } = req.body;
  let proofUrl = '';
  try {
    if (req.file) {
      // Upload with compression and optimization for faster processing
      const up = await cloudinary.uploader.upload(req.file.path, { 
        folder: 'kodxscrims/proofs',
        quality: 'auto:low',
        fetch_format: 'auto',
        width: 800,
        height: 800,
        crop: 'limit'
      });
      proofUrl = up.secure_url;
      fs.unlinkSync(req.file.path);
    }
  } catch (e) {
    console.error('❌ Proof image upload failed:', e.message);
  }
  await Participant.create({ scrimId: scrim._id, teamName, bgmiId, upiTxn, proofUrl });
  res.render('joined', { scrim });
});

app.get('/contact', (req, res) => res.render('contact'));
app.post('/contact', async (req, res) => {
  const { name, email, message } = req.body;
  await Contact.create({ name, email, message });
  res.json({ ok: true });
});

// Admin dashboard direct access
app.get(process.env.ADMIN_PATH || '/admin-9f7c2', async (req, res) => {
  const scrims = await Scrim.find().lean();
  const participants = await Participant.find().sort({ createdAt: -1 }).limit(50).lean();
  const contacts = await Contact.find().sort({ createdAt: -1 }).limit(50).lean();
  res.render('admin_dashboard', { scrims, participants, contacts });
});

app.get((process.env.ADMIN_PATH || '/admin-9f7c2') + '/dashboard', async (req, res) => {
  const scrims = await Scrim.find().lean();
  const participants = await Participant.find().sort({ createdAt: -1 }).limit(50).lean();
  const contacts = await Contact.find().sort({ createdAt: -1 }).limit(50).lean();
  res.render('admin_dashboard', { scrims, participants, contacts });
});

app.post((process.env.ADMIN_PATH || '/admin-9f7c2') + '/scrim', upload.single('banner'), async (req, res) => {
  const { title, description, fee, prize, startAt } = req.body;
  let bannerUrl = '/images/default-banner.jpg';
  if (req.file) {
    const up = await cloudinary.uploader.upload(req.file.path, { folder: 'kodxscrims/banners' });
    bannerUrl = up.secure_url;
    fs.unlinkSync(req.file.path);
  }
  await Scrim.create({ title, description, fee: Number(fee), prize: Number(prize), startAt: new Date(startAt), bannerUrl });
  res.redirect((process.env.ADMIN_PATH || '/admin-9f7c2') + '/dashboard');
});

app.post((process.env.ADMIN_PATH || '/admin-9f7c2') + '/participant/:id/approve', async (req, res) => {
  await Participant.findByIdAndUpdate(req.params.id, { status: 'approved' });
  res.json({ ok: true });
});
app.post((process.env.ADMIN_PATH || '/admin-9f7c2') + '/participant/:id/reject', async (req, res) => {
  await Participant.findByIdAndUpdate(req.params.id, { status: 'rejected' });
  res.json({ ok: true });
});
app.post((process.env.ADMIN_PATH || '/admin-9f7c2') + '/scrim/:id/delete', async (req, res) => {
  try {
    await Participant.deleteMany({ scrimId: req.params.id });
    await Scrim.findByIdAndDelete(req.params.id);
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to delete scrim' });
  }
});
app.get((process.env.ADMIN_PATH || '/admin-9f7c2') + '/logout', (req, res) => {
  req.session.destroy(()=> res.redirect('/'));
});

app.get('/check-admin', async (req, res) => {
  const admins = await Admin.find();
  res.json({ admins: admins.map(a => ({ email: a.email, passwordLength: a.password.length })) });
});

// Start
seedInitial().then(()=> {
  app.listen(PORT, ()=> console.log(`KodxScrims running on port ${PORT}`));
});