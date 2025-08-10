/**
 KodxScrims - minimal ready-to-run Node.js Express app
 Features:
 - Express + EJS
 - MongoDB (mongoose)
 - Cloudinary (uploads)
 - .env configuration
 - Auto-seed admin, dummy scrims and auto-upload QR on first run
 - Simple admin auth (session-based)
 - Join scrim with upload (payment proof) -> uploaded to Cloudinary
 - Contact form (sends EmailJS via client-side - server stores a copy)

 To run:
 1. npm install
 2. node server.js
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
const PORT = process.env.PORT || 3000; // Updated for Replit

// Cloudinary config
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET
});

// Mongoose & models
mongoose.set('strictQuery', true);

// Check if MONGO_URI is provided
if (!process.env.MONGO_URI) {
  console.error('❌ MONGO_URI environment variable is required!');
  console.error('Please add your MongoDB connection string to the .env file');
  process.exit(1);
}

mongoose.connect(process.env.MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(()=> console.log('✅ Connected to MongoDB'))
  .catch(err => { 
    console.error('❌ MongoDB connection error:', err.message); 
    console.error('Please check your MONGO_URI in the .env file');
    process.exit(1); 
  });

const adminSchema = new mongoose.Schema({
  email: String,
  password: String
});
const Admin = mongoose.model('Admin', adminSchema);

const scrimSchema = new mongoose.Schema({
  title: String,
  description: String,
  fee: Number,
  prize: Number,
  startAt: Date,
  bannerUrl: String,
  createdAt: { type: Date, default: Date.now }
});
const Scrim = mongoose.model('Scrim', scrimSchema);

const participantSchema = new mongoose.Schema({
  scrimId: { type: mongoose.Schema.Types.ObjectId, ref: 'Scrim' },
  teamName: String,
  bgmiId: String,
  upiTxn: String,
  proofUrl: String,
  status: { type: String, enum: ['pending','approved','rejected'], default: 'pending' },
  createdAt: { type: Date, default: Date.now }
});
const Participant = mongoose.model('Participant', participantSchema);

const contactSchema = new mongoose.Schema({
  name: String,
  email: String,
  message: String,
  createdAt: { type: Date, default: Date.now }
});
const Contact = mongoose.model('Contact', contactSchema);

// View engine
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Middlewares
app.use(bodyParser.urlencoded({ extended: true, limit: '10mb' }));
app.use(bodyParser.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use(session({
  secret: process.env.SESSION_SECRET || 'kodxsecret2025',
  resave: true, // Changed to true to force session save
  saveUninitialized: true, // Changed to true 
  store: MongoStore.create({ 
    mongoUrl: process.env.MONGO_URI,
    touchAfter: 24 * 3600, // lazy session update
    ttl: 24 * 60 * 60 // 24 hours session TTL
  }),
  cookie: {
    secure: false, // Keep false for HTTP
    httpOnly: false, // Changed to false to allow client-side access
    maxAge: 1000 * 60 * 60 * 24, // 24 hours
    sameSite: 'lax' // Added for better cookie handling
  },
  name: 'kodx-session' // Custom session name
}));

// Multer for uploads (temp storage)
const upload = multer({ dest: 'uploads/' });

// Utility: seed initial data
async function seedInitial() {
  const adminEmail = process.env.ADMIN_EMAIL || 'kodxscrims@gmail.com';
  const adminPass = process.env.ADMIN_PASSWORD || 'KodScrims@2025';
  const admin = await Admin.findOne({ email: adminEmail });
  if (!admin) {
    await Admin.create({ email: adminEmail, password: adminPass });
    console.log('Admin seeded:', adminEmail);
  }
  const count = await Scrim.countDocuments();
  if (count === 0) {
    const now = new Date();
    const scrims = [
      { title: 'BGMI Elite Scrim', description: 'Intense 4v4 open scrim', fee: 50, prize: 500, startAt: new Date(now.getTime() + 24*60*60*1000) },
      { title: 'BGMI Pro League', description: 'Competitive 4v4 ladder', fee: 100, prize: 1000, startAt: new Date(now.getTime() + 3*24*60*60*1000) },
      { title: 'BGMI Night Battle', description: 'Late-night 4v4 fun', fee: 75, prize: 750, startAt: new Date(now.getTime() + 5*24*60*60*1000) }
    ];
    for (let s of scrims) {
      let bannerUrl = '/images/default-banner.jpg';
      await Scrim.create({ ...s, bannerUrl });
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
      } catch (e) {
        console.error('Failed to upload QR to Cloudinary:', e.message);
      }
    } else {
      console.log('No local QR image found to upload.');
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

app.post('/scrim/:id/join', upload.single('proof'), async (req, res) => {
  const scrim = await Scrim.findById(req.params.id);
  if (!scrim) return res.redirect('/');
  const { teamName, bgmiId, upiTxn } = req.body;
  let proofUrl = '';
  if (req.file) {
    try {
      const up = await cloudinary.uploader.upload(req.file.path, { folder: 'kodxscrims/proofs' });
      proofUrl = up.secure_url;
      fs.unlinkSync(req.file.path);
    } catch (e) {
      console.error('Upload failed', e.message);
    }
  }
  await Participant.create({ scrimId: scrim._id, teamName, bgmiId, upiTxn, proofUrl });
  res.render('joined', { scrim });
});

app.post('/contact', async (req, res) => {
  const { name, email, message } = req.body;
  await Contact.create({ name, email, message });
  res.json({ ok: true });
});

// Admin routes
app.get(process.env.ADMIN_PATH || '/admin-9f7c2', (req, res) => {
  console.log('Admin GET - Session ID:', req.sessionID);
  console.log('Admin GET - Session admin:', req.session.admin);
  if (!req.session.admin) return res.render('admin_login', { error: null });
  res.redirect((process.env.ADMIN_PATH || '/admin-9f7c2') + '/dashboard');
});

app.post(process.env.ADMIN_PATH || '/admin-9f7c2', async (req, res) => {
  const { email, password } = req.body;
  console.log('Login attempt:', { email, password: password ? '[PROVIDED]' : '[MISSING]' });
  
  const admin = await Admin.findOne({ email });
  console.log('Admin found:', admin ? 'YES' : 'NO');
  
  if (!admin || admin.password !== password) {
    console.log('Login failed: Invalid credentials');
    return res.render('admin_login', { error: 'Invalid credentials' });
  }
  
  req.session.admin = { email };
  console.log('Login successful - Session ID:', req.sessionID);
  console.log('Login successful - Session admin set to:', req.session.admin);
  console.log('Session saved successfully, redirecting to dashboard');
  res.redirect((process.env.ADMIN_PATH || '/admin-9f7c2') + '/dashboard');
});

app.get((process.env.ADMIN_PATH || '/admin-9f7c2') + '/dashboard', async (req, res) => {
  console.log('Dashboard GET - Session ID:', req.sessionID);
  console.log('Dashboard GET - Session admin:', req.session.admin);
  if (!req.session.admin) {
    console.log('No admin session found, redirecting to login');
    return res.redirect(process.env.ADMIN_PATH || '/admin-9f7c2');
  }
  const scrims = await Scrim.find().lean();
  const participants = await Participant.find().sort({ createdAt: -1 }).limit(50).lean();
  const contacts = await Contact.find().sort({ createdAt: -1 }).limit(50).lean();
  res.render('admin_dashboard', { scrims, participants, contacts });
});

app.post((process.env.ADMIN_PATH || '/admin-9f7c2') + '/scrim', upload.single('banner'), async (req, res) => {
  if (!req.session.admin) return res.redirect(process.env.ADMIN_PATH || '/admin-9f7c2');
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
  if (!req.session.admin) return res.status(403).send('Forbidden');
  await Participant.findByIdAndUpdate(req.params.id, { status: 'approved' });
  res.json({ ok: true });
});

app.post((process.env.ADMIN_PATH || '/admin-9f7c2') + '/participant/:id/reject', async (req, res) => {
  if (!req.session.admin) return res.status(403).send('Forbidden');
  await Participant.findByIdAndUpdate(req.params.id, { status: 'rejected' });
  res.json({ ok: true });
});

app.get((process.env.ADMIN_PATH || '/admin-9f7c2') + '/logout', (req, res) => {
  req.session.destroy(()=> res.redirect('/'));
});

// Temporary route to check admin (remove after testing)
app.get('/check-admin', async (req, res) => {
  const admins = await Admin.find();
  res.json({ admins: admins.map(a => ({ email: a.email, passwordLength: a.password.length })) });
});

// Start server after seeding
seedInitial().then(()=> {
  app.listen(PORT, ()=> console.log(`KodxScrims running on port ${PORT}`));
}).catch(e => {
  console.error('Seed error', e);
  process.exit(1);
});