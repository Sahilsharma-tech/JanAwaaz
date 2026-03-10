const express = require('express');
const router = express.Router();
const Issue = require('../models/Issue');
const { optionalAuth } = require('../middleware/auth');

// GET /api/district/stats - Get district statistics
router.get('/stats', optionalAuth, async (req, res) => {
    try {
        const { district } = req.query;

        if (!district) {
            return res.status(400).json({ error: 'District parameter is required' });
        }

        // Total open issues (pending, accepted, in_progress)
        const totalOpenIssues = await Issue.countDocuments({
            district,
            status: { $in: ['pending', 'accepted', 'in_progress'] }
        });

        // Issues in progress
        const issuesInProgress = await Issue.countDocuments({
            district,
            status: 'in_progress'
        });

        // Issues resolved in last 30 days
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        const issuesResolvedLast30Days = await Issue.countDocuments({
            district,
            status: 'resolved',
            resolvedAt: { $gte: thirtyDaysAgo }
        });

        // Calculate average resolution time
        const resolvedIssues = await Issue.find({
            district,
            status: 'resolved',
            resolvedAt: { $exists: true },
            createdAt: { $exists: true }
        }).select('createdAt resolvedAt');

        let averageResolutionTimeInDays = 0;
        if (resolvedIssues.length > 0) {
            const totalResolutionTimeMs = resolvedIssues.reduce((sum, issue) => {
                const resolutionTime = new Date(issue.resolvedAt) - new Date(issue.createdAt);
                return sum + resolutionTime;
            }, 0);

            const averageResolutionTimeMs = totalResolutionTimeMs / resolvedIssues.length;
            averageResolutionTimeInDays = Math.round((averageResolutionTimeMs / (1000 * 60 * 60 * 24)) * 10) / 10; // Round to 1 decimal
        }

        // Additional stats
        const totalIssues = await Issue.countDocuments({ district });
        const resolvedIssues_total = await Issue.countDocuments({ district, status: 'resolved' });
        const pendingIssues = await Issue.countDocuments({ district, status: 'pending' });

        res.json({
            district,
            stats: {
                totalOpenIssues,
                issuesInProgress,
                issuesResolvedLast30Days,
                averageResolutionTimeInDays,
                // Additional metrics
                totalIssues,
                totalResolvedIssues: resolvedIssues_total,
                pendingIssues,
                resolutionRate: totalIssues > 0 ? Math.round((resolvedIssues_total / totalIssues) * 100) : 0
            }
        });
    } catch (error) {
        console.error('Get district stats error:', error);
        res.status(500).json({ error: 'Error fetching district statistics' });
    }
});

module.exports = router;
