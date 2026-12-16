const express = require('express');
const cors = require('cors');
require('dotenv').config();

const authRoutes = require('./routes/authRoutes');
const academicRoutes = require('./routes/academicRoutes');
const superAdminRoutes = require('./routes/superAdminRoutes');
const db = require('./config/db');
const { ensureDefaultSuperAdmin } = require('./services/superAdminSeed');
const { ensureAccountBlockColumns } = require('./services/accountBlockSchema');

const app = express();
require('./config/proxy').configureProxy(app);
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors({
  origin: (origin, callback) => {
    // allow requests with no origin (like mobile apps, curl, Postman)
    if (!origin) return callback(null, true);
    if (
      origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1') ||
      origin === process.env.CLIENT_URL
    ) {
      return callback(null, true);
    }
    return callback(null, true);
  },
  credentials: true
}));

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Health Check API
app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    system: 'AJIET ERP Backend API Server',
    timestamp: new Date().toISOString()
  });
});

const localFiles = require('./services/localFiles');
app.get('/api/uploads/file', localFiles.serve);
app.use(localFiles.cleanupFailedUploads);
app.use('/uploads/branding', express.static(require('node:path').join(localFiles.root(), 'branding'), { dotfiles: 'deny' }));

// Mount Routes
app.use('/api/auth', authRoutes);
app.use('/api/academic', academicRoutes);
app.use('/api/superadmin', superAdminRoutes);

// 404 Handler
app.use((req, res) => {
  res.status(404).json({ message: 'Endpoint not found.' });
});

// Global Error Handler
app.use((err, req, res, next) => {
  console.error('Unhandled Server Error:', err);
  res.status(500).json({
    message: 'Internal server error.',
    error: process.env.NODE_ENV === 'development' ? err.message : undefined
  });
});

// Start Server
app.listen(PORT, () => {
  console.log(`🚀 AJIET ERP Backend running on http://localhost:${PORT}`);
  Promise.all([
    ensureDefaultSuperAdmin(db),
    ensureAccountBlockColumns(db),
  ]).catch((err) => {
    console.error('Failed to initialize Super Admin startup state:', err.message);
  });
});
