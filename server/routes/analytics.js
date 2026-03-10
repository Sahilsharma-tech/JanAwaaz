const express = require('express');
const router = express.Router();
const Issue = require('../models/Issue');
const Authority = require('../models/Authority');
const User = require('../models/User');
const Rating = require('../models/Rating');
const { authenticate } = require('../middleware/auth');

// Middleware to check admin role
const isAdmin = (req, res, next) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Access denied. Admin privileges required.' });
    }
    next();
};

// GET /api/analytics/summary - Get overall statistics
router.get('/summary', authenticate, isAdmin, async (req, res) => {
    try {
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());

        // Total issues
        const totalIssues = await Issue.countDocuments();

        // Resolved issues
        const resolvedIssues = await Issue.countDocuments({ status: 'resolved' });

        // Issues created today
        const todayIssues = await Issue.countDocuments({
            createdAt: { $gte: todayStart }
        });

        // Issues resolved today
        const todayResolved = await Issue.countDocuments({
            status: 'resolved',
            resolvedAt: { $gte: todayStart }
        });

        // Active districts (districts with at least one issue)
        const activeDistricts = await Issue.distinct('district');

        // Total registered users
        const totalUsers = await User.countDocuments();

        res.json({
            totalIssues,
            resolvedIssues,
            todayIssues,
            todayResolved,
            activeDistricts: activeDistricts.length,
            totalUsers
        });
    } catch (error) {
        console.error('Error fetching analytics summary:', error);
        res.status(500).json({ error: 'Error fetching analytics summary' });
    }
});

// GET /api/analytics/categories - Get issues by category
router.get('/categories', authenticate, isAdmin, async (req, res) => {
    try {
        const categories = await Issue.aggregate([
            {
                $group: {
                    _id: '$category',
                    count: { $sum: 1 }
                }
            },
            {
                $sort: { count: -1 }
            },
            {
                $project: {
                    _id: 0,
                    category: '$_id',
                    count: 1
                }
            }
        ]);

        res.json(categories);
    } catch (error) {
        console.error('Error fetching category analytics:', error);
        res.status(500).json({ error: 'Error fetching category analytics' });
    }
});

// GET /api/analytics/issues-trend - Get issues trend over time
router.get('/issues-trend', authenticate, isAdmin, async (req, res) => {
    try {
        const { days = 30 } = req.query;
        const daysAgo = new Date();
        daysAgo.setDate(daysAgo.getDate() - parseInt(days));

        const trend = await Issue.aggregate([
            {
                $match: {
                    createdAt: { $gte: daysAgo }
                }
            },
            {
                $group: {
                    _id: {
                        $dateToString: { format: '%Y-%m-%d', date: '$createdAt' }
                    },
                    count: { $sum: 1 }
                }
            },
            {
                $sort: { _id: 1 }
            },
            {
                $project: {
                    _id: 0,
                    date: '$_id',
                    count: 1
                }
            }
        ]);

        res.json(trend);
    } catch (error) {
        console.error('Error fetching issues trend:', error);
        res.status(500).json({ error: 'Error fetching issues trend' });
    }
});

// GET /api/analytics/districts - Get district statistics
router.get('/districts', authenticate, isAdmin, async (req, res) => {
    try {
        const { limit = 10 } = req.query;

        const districts = await Issue.aggregate([
            {
                $group: {
                    _id: '$district',
                    issueCount: { $sum: 1 },
                    resolvedCount: {
                        $sum: { $cond: [{ $eq: ['$status', 'resolved'] }, 1, 0] }
                    }
                }
            },
            {
                $sort: { issueCount: -1 }
            },
            {
                $limit: parseInt(limit)
            },
            {
                $project: {
                    _id: 0,
                    district: '$_id',
                    issueCount: 1,
                    resolvedCount: 1
                }
            }
        ]);

        res.json(districts);
    } catch (error) {
        console.error('Error fetching district analytics:', error);
        res.status(500).json({ error: 'Error fetching district analytics' });
    }
});

// GET /api/analytics/authorities - Get authority performance metrics
router.get('/authorities', authenticate, isAdmin, async (req, res) => {
    try {
        const authorities = await Authority.find()
            .populate('userId', 'name email')
            .lean();

        const performanceData = await Promise.all(authorities.map(async (auth) => {
            // Get average rating
            const ratings = await Rating.find({ authorityId: auth._id });
            const averageRating = ratings.length > 0
                ? ratings.reduce((sum, r) => sum + r.rating, 0) / ratings.length
                : 0;

            // Calculate average resolution time
            const resolvedIssues = await Issue.find({
                assignedAuthority: auth.userId._id,
                status: 'resolved',
                resolvedAt: { $exists: true }
            });

            let avgResolutionTime = null;
            if (resolvedIssues.length > 0) {
                const totalDays = resolvedIssues.reduce((sum, issue) => {
                    const days = Math.floor(
                        (new Date(issue.resolvedAt) - new Date(issue.createdAt)) / (1000 * 60 * 60 * 24)
                    );
                    return sum + days;
                }, 0);
                avgResolutionTime = (totalDays / resolvedIssues.length).toFixed(1);
            }

            return {
                name: auth.userId.name,
                department: auth.department,
                issuesAccepted: auth.issuesAccepted || 0,
                issuesResolved: auth.issuesResolved || 0,
                averageRating: averageRating,
                avgResolutionTime: avgResolutionTime
            };
        }));

        // Sort by issues resolved (descending)
        performanceData.sort((a, b) => b.issuesResolved - a.issuesResolved);

        res.json(performanceData);
    } catch (error) {
        console.error('Error fetching authority performance:', error);
        res.status(500).json({ error: 'Error fetching authority performance' });
    }
});

// GET /api/analytics/resolution-time - Get resolution time analytics
router.get('/resolution-time', authenticate, isAdmin, async (req, res) => {
    try {
        const resolvedIssues = await Issue.find({
            status: 'resolved',
            resolvedAt: { $exists: true }
        });

        if (resolvedIssues.length === 0) {
            return res.json({
                averageDays: 0,
                fastestDays: 0,
                slowestDays: 0,
                fastestAuthority: null,
                slowestAuthority: null
            });
        }

        // Calculate resolution times in days
        const resolutionTimes = resolvedIssues.map(issue => {
            const days = Math.floor(
                (new Date(issue.resolvedAt) - new Date(issue.createdAt)) / (1000 * 60 * 60 * 24)
            );
            return {
                days,
                authorityId: issue.assignedAuthority
            };
        });

        // Calculate average
        const averageDays = (
            resolutionTimes.reduce((sum, rt) => sum + rt.days, 0) / resolutionTimes.length
        ).toFixed(1);

        // Find fastest and slowest
        const fastest = resolutionTimes.reduce((min, rt) => rt.days < min.days ? rt : min);
        const slowest = resolutionTimes.reduce((max, rt) => rt.days > max.days ? rt : max);

        // Get authority names
        let fastestAuthority = null;
        let slowestAuthority = null;

        if (fastest.authorityId) {
            const fastAuth = await Authority.findOne({ userId: fastest.authorityId }).populate('userId', 'name');
            if (fastAuth) fastestAuthority = fastAuth.userId.name;
        }

        if (slowest.authorityId) {
            const slowAuth = await Authority.findOne({ userId: slowest.authorityId }).populate('userId', 'name');
            if (slowAuth) slowestAuthority = slowAuth.userId.name;
        }

        res.json({
            averageDays: parseFloat(averageDays),
            fastestDays: fastest.days,
            slowestDays: slowest.days,
            fastestAuthority,
            slowestAuthority
        });
    } catch (error) {
        console.error('Error fetching resolution time analytics:', error);
        res.status(500).json({ error: 'Error fetching resolution time analytics' });
    }
});

module.exports = router;
