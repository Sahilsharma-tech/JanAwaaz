const express = require('express');
const router = express.Router();
const Authority = require('../models/Authority');
const Issue = require('../models/Issue');
const Rating = require('../models/Rating');

// GET /api/leaderboard - Get authority leaderboard
router.get('/', async (req, res) => {
    try {
        const { limit = 50, sortBy = 'resolved' } = req.query;

        // Fetch all authorities with user details
        const authorities = await Authority.find()
            .populate('userId', 'displayName username name avatar')
            .lean();

        // Calculate additional metrics for each authority
        const leaderboardData = await Promise.all(authorities.map(async (authority) => {
            // Get all resolved issues for this authority
            const resolvedIssues = await Issue.find({
                assignedAuthority: authority._id,
                status: 'resolved'
            }).select('createdAt updatedAt');

            // Calculate average resolution time (in days)
            let avgResolutionTime = 0;
            if (resolvedIssues.length > 0) {
                const totalResolutionTime = resolvedIssues.reduce((sum, issue) => {
                    const resolutionTime = (new Date(issue.updatedAt) - new Date(issue.createdAt)) / (1000 * 60 * 60 * 24);
                    return sum + resolutionTime;
                }, 0);
                avgResolutionTime = totalResolutionTime / resolvedIssues.length;
            }

            // Get all ratings for this authority
            const ratings = await Rating.find({ authorityId: authority._id });
            const avgRating = ratings.length > 0 
                ? ratings.reduce((sum, r) => sum + ((r.speedScore + r.efficiencyScore + r.satisfactionScore) / 3), 0) / ratings.length 
                : 0;

            return {
                _id: authority._id,
                name: authority.userId?.displayName || authority.userId?.name || 'Unknown',
                username: authority.userId?.username,
                avatar: authority.userId?.avatar,
                designation: authority.designation,
                department: authority.department,
                jurisdiction: {
                    district: authority.jurisdictionDistrict,
                    state: authority.jurisdictionState
                },
                metrics: {
                    issuesAccepted: authority.issuesAccepted,
                    issuesResolved: authority.issuesResolved,
                    averageRating: avgRating.toFixed(2),
                    averageResolutionTime: avgResolutionTime.toFixed(1),
                    ratingCount: ratings.length
                },
                badge: authority.badge
            };
        }));

        // Sort the leaderboard based on the sortBy parameter
        let sortedLeaderboard;
        switch (sortBy) {
            case 'rating':
                sortedLeaderboard = leaderboardData.sort((a, b) => 
                    parseFloat(b.metrics.averageRating) - parseFloat(a.metrics.averageRating)
                );
                break;
            case 'speed':
                sortedLeaderboard = leaderboardData
                    .filter(a => a.metrics.issuesResolved > 0)
                    .sort((a, b) => 
                        parseFloat(a.metrics.averageResolutionTime) - parseFloat(b.metrics.averageResolutionTime)
                    );
                break;
            case 'resolved':
            default:
                sortedLeaderboard = leaderboardData.sort((a, b) => 
                    b.metrics.issuesResolved - a.metrics.issuesResolved
                );
                break;
        }

        // Apply limit
        const limitedLeaderboard = sortedLeaderboard.slice(0, parseInt(limit));

        // Add rank to each authority
        const rankedLeaderboard = limitedLeaderboard.map((authority, index) => ({
            ...authority,
            rank: index + 1
        }));

        res.json({
            leaderboard: rankedLeaderboard,
            total: authorities.length,
            sortedBy: sortBy
        });
    } catch (error) {
        console.error('Get leaderboard error:', error);
        res.status(500).json({ error: 'Error fetching leaderboard' });
    }
});

module.exports = router;
