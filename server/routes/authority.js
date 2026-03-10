const express = require('express');
const router = express.Router();
const multer = require('multer');
const AuthorityApplication = require('../models/AuthorityApplication');
const User = require('../models/User');
const { authenticate } = require('../middleware/auth');
const cloudinary = require('../config/cloudinary').cloudinary;

// Configure multer for file uploads (memory storage for documents)
const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024 // 10MB limit
    },
    fileFilter: (req, file, cb) => {
        // Accept PDF, JPG, PNG
        const allowedTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Only PDF, JPG, and PNG files are allowed'));
        }
    }
});

// POST /api/authority/apply - Submit authority application
router.post('/apply', authenticate, upload.single('appointmentLetter'), async (req, res) => {
    try {
        const {
            fullName,
            designation,
            department,
            jurisdictionDistrict,
            jurisdictionState,
            officialEmail,
            governmentIdNumber
        } = req.body;

        // Validate required fields
        if (!fullName || !designation || !department || !jurisdictionDistrict || 
            !jurisdictionState || !officialEmail || !governmentIdNumber) {
            return res.status(400).json({ error: 'All fields are required' });
        }

        if (!req.file) {
            return res.status(400).json({ error: 'Appointment letter is required' });
        }

        // Check if user already has a pending or approved application
        const existingApplication = await AuthorityApplication.findOne({
            userId: req.user._id,
            status: { $in: ['pending', 'approved'] }
        });

        if (existingApplication) {
            if (existingApplication.status === 'approved') {
                return res.status(400).json({ error: 'You are already an authority' });
            }
            return res.status(400).json({ error: 'You already have a pending application' });
        }

        // Check if user is already an authority
        if (req.user.role === 'authority') {
            return res.status(400).json({ error: 'You are already an authority' });
        }

        // Upload appointment letter to Cloudinary
        const uploadResult = await new Promise((resolve, reject) => {
            const uploadStream = cloudinary.uploader.upload_stream(
                {
                    folder: 'authority_applications',
                    resource_type: 'auto' // Supports both images and PDFs
                },
                (error, result) => {
                    if (error) reject(error);
                    else resolve(result);
                }
            );
            uploadStream.end(req.file.buffer);
        });

        // Create application
        const application = new AuthorityApplication({
            userId: req.user._id,
            fullName,
            designation,
            department,
            jurisdictionDistrict,
            jurisdictionState,
            officialEmail,
            governmentIdNumber,
            appointmentLetterUrl: uploadResult.secure_url,
            status: 'pending'
        });

        await application.save();

        res.status(201).json({
            message: 'Authority application submitted successfully. Please wait for admin review.',
            application: {
                id: application._id,
                status: application.status,
                createdAt: application.createdAt
            }
        });

    } catch (error) {
        console.error('Authority application error:', error);
        res.status(500).json({ error: 'Error submitting authority application' });
    }
});

// GET /api/authority/status - Check application status
router.get('/status', authenticate, async (req, res) => {
    try {
        const application = await AuthorityApplication.findOne({ 
            userId: req.user._id 
        }).sort({ createdAt: -1 });

        if (!application) {
            return res.json({ hasApplication: false });
        }

        res.json({
            hasApplication: true,
            application: {
                id: application._id,
                fullName: application.fullName,
                designation: application.designation,
                department: application.department,
                status: application.status,
                createdAt: application.createdAt,
                reviewedAt: application.reviewedAt,
                rejectionReason: application.rejectionReason
            }
        });

    } catch (error) {
        console.error('Error checking application status:', error);
        res.status(500).json({ error: 'Error checking application status' });
    }
});

module.exports = router;
