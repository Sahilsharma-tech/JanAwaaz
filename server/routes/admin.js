const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Issue = require('../models/Issue');
const { authenticate, isAdmin } = require('../middleware/auth');
const { getEscalatedIssues, checkAndEscalateOverdueIssues } = require('../utils/deadlineTracking');
const { createAuditLog, getAuditLogs, getEntityAuditLogs, getRecentAuditLogs } = require('../utils/auditLog');

// All routes require admin authentication
router.use(authenticate, isAdmin);

// GET /api/admin/stats - Get dashboard statistics
router.get('/stats', async (req, res) => {
    try {
        const stats = {
            totalUsers: await User.countDocuments(),
            totalIssues: await Issue.countDocuments(),
            pendingIssues: await Issue.countDocuments({ status: 'pending' }),
            resolvedIssues: await Issue.countDocuments({ status: 'resolved' }),
            bannedUsers: await User.countDocuments({ isBanned: true }),
            unverifiedAuthorities: await User.countDocuments({ role: 'authority', isVerified: false }),
            featuredIssues: await Issue.countDocuments({ isFeatured: true })
        };

        res.json({ stats });
    } catch (error) {
        console.error('Error fetching stats:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/admin/users - Get all users with filters
router.get('/users', async (req, res) => {
    try {
        const { role, banned, verified, page = 1, limit = 20 } = req.query;
        
        const query = {};
        if (role) query.role = role;
        if (banned !== undefined) query.isBanned = banned === 'true';
        if (verified !== undefined) query.isVerified = verified === 'true';

        const users = await User.find(query)
            .select('-passwordHash')
            .sort({ createdAt: -1 })
            .limit(parseInt(limit))
            .skip((parseInt(page) - 1) * parseInt(limit));

        const total = await User.countDocuments(query);

        res.json({ 
            users,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total,
                pages: Math.ceil(total / parseInt(limit))
            }
        });
    } catch (error) {
        console.error('Error fetching users:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/admin/issues - Get all issues with filters
router.get('/issues', async (req, res) => {
    try {
        const { status, featured, category, page = 1, limit = 20 } = req.query;
        
        const query = {};
        if (status) query.status = status;
        if (featured !== undefined) query.isFeatured = featured === 'true';
        if (category) query.category = category;

        const issues = await Issue.find(query)
            .populate('reportedBy', 'displayName username email')
            .populate('assignedAuthority', 'displayName username')
            .sort({ createdAt: -1 })
            .limit(parseInt(limit))
            .skip((parseInt(page) - 1) * parseInt(limit));

        const total = await Issue.countDocuments(query);

        res.json({ 
            issues,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total,
                pages: Math.ceil(total / parseInt(limit))
            }
        });
    } catch (error) {
        console.error('Error fetching issues:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/admin/users/:userId/ban - Ban a user
router.post('/users/:userId/ban', async (req, res) => {
    try {
        const { userId } = req.params;

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Cannot ban admins
        if (user.role === 'admin') {
            return res.status(403).json({ error: 'Cannot ban admin users' });
        }

        user.isBanned = true;
        await user.save();

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'user_banned',
            entityType: 'User',
            entityId: user._id,
            metadata: { username: user.username, email: user.email }
        });

        res.json({ 
            message: 'User banned successfully',
            user: {
                _id: user._id,
                username: user.username,
                isBanned: user.isBanned
            }
        });
    } catch (error) {
        console.error('Error banning user:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/admin/users/:userId/unban - Unban a user
router.post('/users/:userId/unban', async (req, res) => {
    try {
        const { userId } = req.params;

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        user.isBanned = false;
        await user.save();

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'user_unbanned',
            entityType: 'User',
            entityId: user._id,
            metadata: { username: user.username, email: user.email }
        });

        res.json({ 
            message: 'User unbanned successfully',
            user: {
                _id: user._id,
                username: user.username,
                isBanned: user.isBanned
            }
        });
    } catch (error) {
        console.error('Error unbanning user:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/admin/users/:userId/verify - Verify an authority account
router.post('/users/:userId/verify', async (req, res) => {
    try {
        const { userId } = req.params;

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        if (user.role !== 'authority') {
            return res.status(400).json({ error: 'Only authority accounts can be verified' });
        }

        user.isVerified = true;
        await user.save();

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'user_verified',
            entityType: 'User',
            entityId: user._id,
            metadata: { username: user.username, role: user.role }
        });

        res.json({ 
            message: 'Authority verified successfully',
            user: {
                _id: user._id,
                username: user.username,
                isVerified: user.isVerified
            }
        });
    } catch (error) {
        console.error('Error verifying user:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/admin/users/:userId/unverify - Unverify an authority account
router.post('/users/:userId/unverify', async (req, res) => {
    try {
        const { userId } = req.params;

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        user.isVerified = false;
        await user.save();

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'user_unverified',
            entityType: 'User',
            entityId: user._id,
            metadata: { username: user.username, role: user.role }
        });

        res.json({ 
            message: 'Authority verification removed',
            user: {
                _id: user._id,
                username: user.username,
                isVerified: user.isVerified
            }
        });
    } catch (error) {
        console.error('Error unverifying user:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE /api/admin/issues/:issueId - Delete an issue
router.delete('/issues/:issueId', async (req, res) => {
    try {
        const { issueId } = req.params;

        const issue = await Issue.findByIdAndDelete(issueId);
        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'issue_deleted',
            entityType: 'Issue',
            entityId: issueId,
            metadata: { title: issue.title, district: issue.district }
        });

        res.json({ message: 'Issue deleted successfully' });
    } catch (error) {
        console.error('Error deleting issue:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/admin/issues/:issueId/feature - Feature an issue
router.post('/issues/:issueId/feature', async (req, res) => {
    try {
        const { issueId } = req.params;

        const issue = await Issue.findById(issueId);
        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        issue.isFeatured = true;
        await issue.save();

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'issue_featured',
            entityType: 'Issue',
            entityId: issue._id,
            metadata: { title: issue.title }
        });

        res.json({ 
            message: 'Issue featured successfully',
            issue: {
                _id: issue._id,
                title: issue.title,
                isFeatured: issue.isFeatured
            }
        });
    } catch (error) {
        console.error('Error featuring issue:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/admin/issues/:issueId/unfeature - Unfeature an issue
router.post('/issues/:issueId/unfeature', async (req, res) => {
    try {
        const { issueId } = req.params;

        const issue = await Issue.findById(issueId);
        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        issue.isFeatured = false;
        await issue.save();

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'issue_unfeatured',
            entityType: 'Issue',
            entityId: issue._id,
            metadata: { title: issue.title }
        });

        res.json({ 
            message: 'Issue unfeatured successfully',
            issue: {
                _id: issue._id,
                title: issue.title,
                isFeatured: issue.isFeatured
            }
        });
    } catch (error) {
        console.error('Error unfeaturing issue:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// DELETE /api/admin/users/:userId - Delete a user (dangerous operation)
router.delete('/users/:userId', async (req, res) => {
    try {
        const { userId } = req.params;

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Cannot delete admins
        if (user.role === 'admin') {
            return res.status(403).json({ error: 'Cannot delete admin users' });
        }

        await User.findByIdAndDelete(userId);

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'user_deleted',
            entityType: 'User',
            entityId: userId,
            metadata: { username: user.username, role: user.role }
        });

        res.json({ message: 'User deleted successfully' });
    } catch (error) {
        console.error('Error deleting user:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/admin/moderation - Get flagged issues for moderation
router.get('/moderation', async (req, res) => {
    try {
        const { page = 1, limit = 20 } = req.query;
        
        const flaggedIssues = await Issue.find({ isFlagged: true })
            .populate('reportedBy', 'displayName username email')
            .populate('assignedAuthority', 'displayName username')
            .sort({ createdAt: -1 })
            .limit(parseInt(limit))
            .skip((parseInt(page) - 1) * parseInt(limit));

        const total = await Issue.countDocuments({ isFlagged: true });

        res.json({ 
            flaggedIssues,
            pagination: {
                page: parseInt(page),
                limit: parseInt(limit),
                total,
                pages: Math.ceil(total / parseInt(limit))
            }
        });
    } catch (error) {
        console.error('Error fetching flagged issues:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/admin/ban-user - Ban a user (alternative route)
router.post('/ban-user', async (req, res) => {
    try {
        const { userId, reason } = req.body;

        if (!userId) {
            return res.status(400).json({ error: 'User ID is required' });
        }

        const user = await User.findById(userId);
        if (!user) {
            return res.status(404).json({ error: 'User not found' });
        }

        // Cannot ban admins
        if (user.role === 'admin') {
            return res.status(403).json({ error: 'Cannot ban admin users' });
        }

        user.isBanned = true;
        await user.save();

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'user_banned',
            entityType: 'User',
            entityId: user._id,
            metadata: { username: user.username, reason: reason || 'No reason provided' }
        });

        res.json({ 
            message: 'User banned successfully',
            user: {
                _id: user._id,
                username: user.username,
                isBanned: user.isBanned
            }
        });
    } catch (error) {
        console.error('Error banning user:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/admin/escalated - Get all escalated issues
router.get('/escalated', async (req, res) => {
    try {
        const { district, state } = req.query;
        const filters = {};
        
        if (district) filters.district = district;
        if (state) filters.state = state;
        
        const escalatedIssues = await getEscalatedIssues(filters);
        
        res.json({ 
            escalatedIssues,
            count: escalatedIssues.length
        });
    } catch (error) {
        console.error('Error fetching escalated issues:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// POST /api/admin/check-deadlines - Manually trigger deadline check
router.post('/check-deadlines', async (req, res) => {
    try {
        const escalatedCount = await checkAndEscalateOverdueIssues();
        
        res.json({ 
            message: 'Deadline check completed',
            escalatedCount
        });
    } catch (error) {
        console.error('Error checking deadlines:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/admin/audit-logs - Get audit logs with filters
router.get('/audit-logs', async (req, res) => {
    try {
        const { action, entityType, actorId, page = 1, limit = 50 } = req.query;
        
        const filters = {};
        if (action) filters.action = action;
        if (entityType) filters.entityType = entityType;
        if (actorId) filters.actorId = actorId;
        
        const result = await getAuditLogs(filters, {
            page: parseInt(page),
            limit: parseInt(limit)
        });
        
        res.json(result);
    } catch (error) {
        console.error('Error fetching audit logs:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/admin/audit-logs/recent - Get recent audit logs
router.get('/audit-logs/recent', async (req, res) => {
    try {
        const { limit = 20 } = req.query;
        
        const logs = await getRecentAuditLogs(parseInt(limit));
        
        res.json({ logs, count: logs.length });
    } catch (error) {
        console.error('Error fetching recent audit logs:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

// GET /api/admin/audit-logs/entity/:entityType/:entityId - Get audit logs for specific entity
router.get('/audit-logs/entity/:entityType/:entityId', async (req, res) => {
    try {
        const { entityType, entityId } = req.params;
        
        const logs = await getEntityAuditLogs(entityType, entityId);
        
        res.json({ logs, count: logs.length });
    } catch (error) {
        console.error('Error fetching entity audit logs:', error);
        res.status(500).json({ error: 'Server error' });
    }
});

module.exports = router;
