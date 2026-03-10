const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
require('dotenv').config();

const app = express();
const server = http.createServer(app);

// Initialize Socket.IO with CORS configuration
const io = new Server(server, {
    cors: {
        origin: process.env.CLIENT_URL || "*",
        methods: ["GET", "POST"],
        credentials: true
    }
});

// Make io accessible to routes
app.set('io', io);

// Middleware - CORS configuration for production
const corsOptions = {
    origin: function (origin, callback) {
        // Allow requests with no origin (like mobile apps, Postman, or same-origin)
        if (!origin) return callback(null, true);
        
        const allowedOrigins = [
            'http://localhost:5000',
            'http://127.0.0.1:5000',
            process.env.CLIENT_URL
        ].filter(Boolean); // Remove undefined values
        
        if (allowedOrigins.includes(origin) || process.env.NODE_ENV === 'production') {
            callback(null, true);
        } else {
            callback(new Error('Not allowed by CORS'));
        }
    },
    credentials: true
};

app.use(cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve static files from public, css, and js directories
app.use(express.static(path.join(__dirname, '../public')));
app.use('/css', express.static(path.join(__dirname, '../css')));
app.use('/js', express.static(path.join(__dirname, '../js')));

// MongoDB Connection
mongoose.connect(process.env.MONGODB_URI)
.then(() => {
    console.log('✅ Connected to MongoDB Atlas');
    
    // Start deadline tracking after DB connection
    const { checkAndEscalateOverdueIssues } = require('./utils/deadlineTracking');
    
    // Run initial check
    checkAndEscalateOverdueIssues().catch(err => {
        console.error('Error in initial deadline check:', err);
    });
    
    // Check for overdue issues every hour
    setInterval(async () => {
        try {
            await checkAndEscalateOverdueIssues();
        } catch (error) {
            console.error('Error in scheduled deadline check:', error);
        }
    }, 60 * 60 * 1000); // Every hour
    
    console.log('⏰ Deadline tracking scheduler started');
})
.catch((err) => console.error('❌ MongoDB connection error:', err));

// Import Routes
const authRoutes = require('./routes/auth');
const issueRoutes = require('./routes/issues');
const commentRoutes = require('./routes/comments');
const userRoutes = require('./routes/users');
const ratingRoutes = require('./routes/ratings');
const adminRoutes = require('./routes/admin');
const notificationRoutes = require('./routes/notifications');
const petitionRoutes = require('./routes/petitions');
const leaderboardRoutes = require('./routes/leaderboard');
const feedRoutes = require('./routes/feed');
const districtRoutes = require('./routes/district');
const statsRoutes = require('./routes/stats');
const verificationRoutes = require('./routes/verification');
const authorityRoutes = require('./routes/authority');
const adminAuthorityRoutes = require('./routes/adminAuthority');
const analyticsRoutes = require('./routes/analytics');

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/verification', verificationRoutes);
app.use('/api/authority', authorityRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/admin', adminAuthorityRoutes);
app.use('/api/issues', issueRoutes);
app.use('/api/comments', commentRoutes);
app.use('/api/users', userRoutes);
app.use('/api/ratings', ratingRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/petitions', petitionRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/feed', feedRoutes);
app.use('/api/district', districtRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/analytics', analyticsRoutes);

// Serve frontend pages
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'index.html'));
});

app.get('/home', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'index.html'));
});

app.get('/login', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'login.html'));
});

app.get('/district', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'district.html'));
});

app.get('/issue/:id', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'issue.html'));
});

app.get('/profile', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'profile.html'));
});

app.get('/profile/:username', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'profile.html'));
});

app.get('/comment/:id', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'comment.html'));
});

app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'admin.html'));
});

app.get('/leaderboard', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'leaderboard.html'));
});

app.get('/verify', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'verify.html'));
});

app.get('/apply-authority', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'apply-authority.html'));
});

app.get('/admin-authorities', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'admin-authorities.html'));
});

app.get('/authority-profile', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'authority-profile.html'));
});

app.get('/analytics', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'analytics.html'));
});

app.get('/india', (req, res) => {
    res.sendFile(path.join(__dirname, '../public', 'india.html'));
});

// Error handling middleware
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ error: 'Something went wrong!' });
});

// Socket.IO Connection Handler
io.on('connection', (socket) => {
    console.log('✅ User connected:', socket.id);
    
    // Join district room
    socket.on('join_district', (district) => {
        socket.join(`district_${district}`);
        console.log(`User ${socket.id} joined district: ${district}`);
    });
    
    // Join issue room
    socket.on('join_issue', (issueId) => {
        socket.join(`issue_${issueId}`);
        console.log(`User ${socket.id} joined issue: ${issueId}`);
    });
    
    // Leave district room
    socket.on('leave_district', (district) => {
        socket.leave(`district_${district}`);
        console.log(`User ${socket.id} left district: ${district}`);
    });
    
    // Leave issue room
    socket.on('leave_issue', (issueId) => {
        socket.leave(`issue_${issueId}`);
        console.log(`User ${socket.id} left issue: ${issueId}`);
    });
    
    // Join user's personal room (for notifications)
    socket.on('join_user', (userId) => {
        socket.join(`user_${userId}`);
        console.log(`User ${socket.id} joined personal room: ${userId}`);
    });
    
    // Handle disconnect
    socket.on('disconnect', () => {
        console.log('❌ User disconnected:', socket.id);
    });
});

// Start server
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`📍 Access the app at http://localhost:${PORT}`);
    console.log(`🔌 Socket.IO server ready`);
});
