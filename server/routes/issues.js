const express = require('express');
const router = express.Router();
const Issue = require('../models/Issue');
const User = require('../models/User');
const Upvote = require('../models/Upvote');
const Comment = require('../models/Comment');
const Petition = require('../models/Petition');
const SocialShare = require('../models/SocialShare');
const IssueUpdate = require('../models/IssueUpdate');
const IssueFollower = require('../models/IssueFollower');
const Notification = require('../models/Notification');
const { authenticate, optionalAuth, isAuthority, requireVerification } = require('../middleware/auth');
const { moderateMultipleFields } = require('../utils/moderation');
const { upload } = require('../config/cloudinary');
const { notifyIssueAccepted, notifyIssueStatusUpdate } = require('../utils/notifications');
const { updateIssueSeverity } = require('../utils/severity');
const { findSimilarIssue } = require('../utils/duplicateDetection');
const { updateAuthorityBadge } = require('../utils/badges');
const { createAuditLog } = require('../utils/auditLog');
const Authority = require('../models/Authority');

// Helper function to format issue for anonymous display
function formatIssueForDisplay(issue, currentUserId = null) {
    const issueObj = issue.toObject ? issue.toObject() : issue;
    
    if (issueObj.isAnonymous) {
        // If the current user is the reporter, admin, or assigned authority, show real info
        const canSeeReporter = currentUserId && (
            issueObj.reportedBy?._id?.toString() === currentUserId.toString() ||
            issueObj.reportedBy?.toString() === currentUserId.toString()
        );
        
        if (!canSeeReporter) {
            issueObj.reportedBy = {
                displayName: 'Anonymous Citizen',
                username: 'anonymous',
                name: 'Anonymous Citizen'
            };
        }
    }
    
    return issueObj;
}

// Get nearby issues based on location
router.get('/nearby', optionalAuth, async (req, res) => {
    try {
        const { lat, lng, radius = 10 } = req.query;

        if (!lat || !lng) {
            return res.status(400).json({ error: 'Latitude and longitude are required' });
        }

        const latitude = parseFloat(lat);
        const longitude = parseFloat(lng);
        const radiusKm = parseFloat(radius);

        if (isNaN(latitude) || isNaN(longitude) || isNaN(radiusKm)) {
            return res.status(400).json({ error: 'Invalid coordinates or radius' });
        }

        // Find issues within radius using MongoDB geospatial query
        // Convert radius from km to radians (radius / earth radius in km)
        const radiusInRadians = radiusKm / 6371;

        const issues = await Issue.find({
            latitude: { $exists: true },
            longitude: { $exists: true },
            $expr: {
                $lte: [
                    {
                        $sqrt: {
                            $add: [
                                { $pow: [{ $subtract: ['$latitude', latitude] }, 2] },
                                { $pow: [{ $subtract: ['$longitude', longitude] }, 2] }
                            ]
                        }
                    },
                    radiusInRadians
                ]
            }
        })
            .limit(100)
            .sort({ upvoteCount: -1, createdAt: -1 })
            .populate('reportedBy', 'displayName username name avatar')
            .populate('assignedAuthority', 'name');

        // Format issues for anonymous display
        const formattedIssues = issues.map(issue => 
            formatIssueForDisplay(issue, req.user?._id)
        );

        res.json({ 
            issues: formattedIssues,
            count: formattedIssues.length,
            radius: radiusKm,
            center: { lat: latitude, lng: longitude }
        });
    } catch (error) {
        console.error('Get nearby issues error:', error);
        res.status(500).json({ error: 'Error fetching nearby issues' });
    }
});

// Get all issues (with filters)
router.get('/', optionalAuth, async (req, res) => {
    try {
        const { district, status, category, sort, page = 1, limit = 100, verifiedOnly } = req.query;
        let query = {};

        if (district) query.district = district;
        if (status) query.status = status;
        if (category) query.category = category;

        let sortOption = { createdAt: -1 };
        if (sort === 'upvotes') sortOption = { upvoteCount: -1 };
        if (sort === 'oldest') sortOption = { createdAt: 1 };
        if (sort === 'severity') sortOption = { severityScore: -1 };

        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;

        // Build populate options with conditional match for verified users
        let populateOptions = {
            path: 'reportedBy',
            select: 'displayName username name avatar isVerified isAadhaarVerified'
        };

        // If verifiedOnly filter is set, add match condition
        if (verifiedOnly === 'true') {
            populateOptions.match = {
                $or: [
                    { isVerified: true },
                    { isAadhaarVerified: true }
                ]
            };
        }

        const issues = await Issue.find(query)
            .sort(sortOption)
            .skip(skip)
            .limit(limitNum)
            .populate(populateOptions)
            .populate('assignedAuthority', 'name');

        // Filter out issues where reportedBy is null (when verified filter doesn't match)
        const filteredIssues = verifiedOnly === 'true' 
            ? issues.filter(issue => issue.reportedBy !== null)
            : issues;

        const total = await Issue.countDocuments(query);

        // Format issues for anonymous display
        const formattedIssues = filteredIssues.map(issue => 
            formatIssueForDisplay(issue, req.user?._id)
        );

        res.json({ 
            issues: formattedIssues,
            pagination: {
                page: pageNum,
                limit: limitNum,
                total: verifiedOnly === 'true' ? formattedIssues.length : total,
                totalPages: Math.ceil((verifiedOnly === 'true' ? formattedIssues.length : total) / limitNum),
                hasMore: skip + filteredIssues.length < (verifiedOnly === 'true' ? formattedIssues.length : total)
            }
        });
    } catch (error) {
        console.error('Get issues error:', error);
        res.status(500).json({ error: 'Error fetching issues' });
    }
});

// Get single issue by ID
router.get('/:id', optionalAuth, async (req, res) => {
    try {
        const issue = await Issue.findById(req.params.id)
            .populate('reportedBy', 'displayName username name email avatar district isVerified isAadhaarVerified')
            .populate('assignedAuthority', 'name email');

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        // Increment view count
        issue.viewCount = (issue.viewCount || 0) + 1;
        await issue.save();

        // Check if current user has upvoted
        let hasUpvoted = false;
        let isFollowing = false;
        if (req.user) {
            const upvote = await Upvote.findOne({ userId: req.user._id, issueId: issue._id });
            hasUpvoted = !!upvote;
            
            const follower = await IssueFollower.findOne({ userId: req.user._id, issueId: issue._id });
            isFollowing = !!follower;
        }

        // Format for anonymous display
        const formattedIssue = formatIssueForDisplay(issue, req.user?._id);

        res.json({ issue: formattedIssue, hasUpvoted, isFollowing });
    } catch (error) {
        console.error('Get issue error:', error);
        res.status(500).json({ error: 'Error fetching issue' });
    }
});

// Upload images for issue
router.post('/upload-images', authenticate, upload.array('images', 5), async (req, res) => {
    try {
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({ error: 'No images uploaded' });
        }

        const images = req.files.map(file => ({
            url: file.path,
            publicId: file.filename
        }));

        res.json({ 
            message: 'Images uploaded successfully',
            images 
        });
    } catch (error) {
        console.error('Upload images error:', error);
        res.status(500).json({ error: 'Error uploading images' });
    }
});

// Create new issue
router.post('/', authenticate, requireVerification, async (req, res) => {
    try {
        const { title, description, category, district, state, latitude, longitude, images, isAnonymous } = req.body;

        // Moderate content before creating issue
        const moderationResult = await moderateMultipleFields({
            title: title,
            description: description
        });

        if (moderationResult.isViolation) {
            console.log('Content moderation blocked issue:', moderationResult);
            return res.status(400).json({ 
                error: 'Content Policy Violation',
                message: 'Your submission contains content that violates our community guidelines. Please revise and try again.',
                details: moderationResult.message,
                violations: moderationResult.violations
            });
        }

        // Check for duplicate issues in same district
        const duplicateCheck = await findSimilarIssue(title, district, 70);
        
        if (duplicateCheck) {
            return res.status(409).json({
                error: 'Duplicate Issue Detected',
                message: 'A similar issue already exists in your district.',
                similarIssue: {
                    id: duplicateCheck.similarIssue._id,
                    title: duplicateCheck.similarIssue.title,
                    status: duplicateCheck.similarIssue.status,
                    createdAt: duplicateCheck.similarIssue.createdAt
                },
                similarity: duplicateCheck.similarity
            });
        }

        const issue = new Issue({
            title,
            description,
            category,
            district,
            state,
            latitude,
            longitude,
            images: images || [],
            reportedBy: req.user._id,
            isAnonymous: isAnonymous || false
        });

        await issue.save();
        
        // Populate reporter info conditionally based on anonymous status
        if (!issue.isAnonymous) {
            await issue.populate('reportedBy', 'name avatar displayName username');
        }

        // Emit real-time event for issue creation
        const io = req.app.get('io');
        if (io) {
            io.to(`district_${district}`).emit('issue_created', {
                issue: formatIssueForDisplay(issue),
                district
            });
        }

        res.status(201).json({
            message: 'Issue created successfully',
            issue
        });
    } catch (error) {
        console.error('Create issue error:', error);
        res.status(500).json({ error: 'Error creating issue' });
    }
});

// Upvote/unupvote issue
router.post('/:id/upvote', authenticate, requireVerification, async (req, res) => {
    try {
        const issue = await Issue.findById(req.params.id);
        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        const userId = req.user._id;

        // Check if user is trying to upvote their own issue
        if (issue.reportedBy.toString() === userId.toString()) {
            return res.status(403).json({ error: 'You cannot upvote your own issue' });
        }

        const existingUpvote = await Upvote.findOne({ userId, issueId: issue._id });

        if (existingUpvote) {
            // Remove upvote
            await Upvote.deleteOne({ _id: existingUpvote._id });
            issue.severityScore = issue.calculateSeverityScore();
            await issue.save();
            
            res.json({
                message: 'Upvote removed',
                upvoteCount: issue.upvoteCount,
                severityScore: issue.severityScore,
                hasUpvoted: false
            });
        } else {
            // Add upvote
            await Upvote.create({ userId, issueId: issue._id });
            issue.upvoteCount += 1;
            issue.severityScore = issue.calculateSeverityScore();
            await issue.save();
            
            // Emit real-time event for upvote
            const io = req.app.get('io');
            if (io) {
                io.to(`issue_${issue._id}`).emit('issue_upvoted', {
                    issueId: issue._id,
                    upvotes: issue.upvoteCount
                });
            }
            
            // Check if issue reached 10,000 upvotes and create petition automatically
            let petitionCreated = false;
            if (issue.upvoteCount >= 10000 && !issue.isPetition) {
                try {
                    // Check if petition already exists
                    const existingPetition = await Petition.findOne({ issueId: issue._id });
                    
                    if (!existingPetition) {
                        // Create petition
                        const petition = await Petition.create({
                            issueId: issue._id,
                            status: 'pending',
                            upvoteCountAtCreation: issue.upvoteCount,
                            petitionDocument: {
                                title: issue.title,
                                description: issue.description,
                                district: issue.district,
                                state: issue.state,
                                category: issue.category,
                                upvoteCount: issue.upvoteCount,
                                dateReported: issue.createdAt
                            }
                        });
                        
                        // Mark issue as petition
                        issue.isPetition = true;
                        issue.petitionCreatedAt = new Date();
                        await issue.save();
                        
                        petitionCreated = true;
                        console.log(`✨ Petition created for issue ${issue._id} with ${issue.upvoteCount} upvotes`);
                    }
                } catch (petitionError) {
                    console.error('Error creating petition:', petitionError);
                    // Don't fail the upvote if petition creation fails
                }
            }
            
            // Check for viral promotion (500 upvotes)
            let viralPromotionTriggered = false;
            if (issue.upvoteCount >= 500 && !issue.isPanIndiaFeatured) {
                issue.isPanIndiaFeatured = true;
                await issue.save();
                viralPromotionTriggered = true;
                console.log(`🔥 Issue ${issue._id} promoted to Pan-India featured with ${issue.upvoteCount} upvotes`);
            }
            
            res.json({
                message: 'Issue upvoted',
                upvoteCount: issue.upvoteCount,
                severityScore: issue.severityScore,
                hasUpvoted: true,
                petitionCreated,
                isPetition: issue.isPetition,
                isPanIndiaFeatured: issue.isPanIndiaFeatured,
                viralPromotionTriggered
            });
        }
    } catch (error) {
        console.error('Upvote error:', error);
        res.status(500).json({ error: 'Error updating upvote' });
    }
});

// Update issue status (authorities only)
router.patch('/:id/status', authenticate, isAuthority, async (req, res) => {
    try {
        const { status } = req.body;
        const issue = await Issue.findById(req.params.id).populate('reportedBy');

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        const oldStatus = issue.status;
        issue.status = status;
        issue.updatedAt = new Date();

        if (status === 'accepted' && !issue.assignedAuthority) {
            issue.assignedAuthority = req.user._id;
        }

        // Handle resolved status
        if (status === 'resolved' && oldStatus !== 'resolved') {
            issue.resolvedAt = new Date();
            
            // Update authority's issuesResolved counter
            if (issue.assignedAuthority) {
                const authority = await Authority.findOne({ userId: issue.assignedAuthority });
                if (authority) {
                    authority.issuesResolved += 1;
                    await authority.save();
                    
                    // Update badge
                    await updateAuthorityBadge(authority._id);
                }
            }
            
            // Audit log for resolved
            await createAuditLog({
                actorId: req.user._id,
                action: 'issue_resolved',
                entityType: 'Issue',
                entityId: issue._id,
                metadata: { oldStatus, newStatus: status, title: issue.title }
            });
        }

        await issue.save();

        // Emit real-time event for status update
        const io = req.app.get('io');
        if (io) {
            io.to(`issue_${issue._id}`).emit('issue_status_updated', {
                issueId: issue._id,
                status: status,
                statusBy: req.user.name
            });
            
            // Emit resolved event if resolved
            if (status === 'resolved' && oldStatus !== 'resolved') {
                io.to(`issue_${issue._id}`).emit('issue_resolved', {
                    issueId: issue._id,
                    resolvedBy: req.user.name
                });
            }
        }

        // Send notification for status change
        if (oldStatus !== status && issue.reportedBy._id.toString() !== req.user._id.toString()) {
            if (status === 'accepted') {
                await notifyIssueAccepted(issue, req.user);
            } else {
                await notifyIssueStatusUpdate(issue, status, req.user);
            }
        }

        // Notify followers about status change
        const followers = await IssueFollower.find({ issueId: issue._id });
        for (const follower of followers) {
            // Don't notify the user who made the change or the reporter (already notified)
            if (follower.userId.toString() !== req.user._id.toString() && 
                follower.userId.toString() !== issue.reportedBy._id.toString()) {
                await Notification.create({
                    recipientId: follower.userId,
                    type: 'issue_status_change',
                    title: 'Issue Status Changed',
                    message: `An issue you're following changed status to ${status}`,
                    link: `/issue.html?id=${issue._id}`,
                    metadata: {
                        issueId: issue._id,
                        issueTitle: issue.title,
                        oldStatus,
                        newStatus: status
                    }
                });
            }
        }

        res.json({
            message: 'Issue status updated',
            issue
        });
    } catch (error) {
        console.error('Update status error:', error);
        res.status(500).json({ error: 'Error updating status' });
    }
});

// Accept issue (authorities only)
router.post('/:id/accept', authenticate, isAuthority, async (req, res) => {
    try {
        if (req.user.role !== 'authority') {
            return res.status(403).json({ error: 'Only authorities can accept issues' });
        }
        const { deadline } = req.body;
        const issue = await Issue.findById(req.params.id).populate('reportedBy');

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        // Validate deadline
        if (!deadline) {
            return res.status(400).json({ error: 'Deadline is required when accepting an issue' });
        }

        const deadlineDate = new Date(deadline);
        if (isNaN(deadlineDate.getTime()) || deadlineDate <= new Date()) {
            return res.status(400).json({ error: 'Deadline must be a valid future date' });
        }

        // Update issue status to accepted
        issue.status = 'accepted';
        issue.updatedAt = new Date();
        issue.deadline = deadlineDate;
        
        // Assign authority if not already assigned
        if (!issue.assignedAuthority) {
            issue.assignedAuthority = req.user._id;
        }

        // Update authority's issuesAccepted counter
        const authority = await Authority.findOne({ userId: req.user._id });
        if (authority) {
            authority.issuesAccepted += 1;
            await authority.save();
        }

        await issue.save();
        await issue.populate('assignedAuthority', 'name email');

        // Emit real-time event for issue acceptance
        const io = req.app.get('io');
        if (io) {
            io.to(`issue_${issue._id}`).emit('issue_status_updated', {
                issueId: issue._id,
                status: 'accepted',
                statusBy: req.user.name
            });
        }

        // Send notification to issue reporter
        if (issue.reportedBy._id.toString() !== req.user._id.toString()) {
            await notifyIssueAccepted(issue, req.user);
        }

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'issue_accepted',
            entityType: 'Issue',
            entityId: issue._id,
            metadata: { title: issue.title, deadline: deadlineDate }
        });

        res.json({
            message: 'Issue accepted successfully',
            issue,
            deadline: deadlineDate
        });
    } catch (error) {
        console.error('Accept issue error:', error);
        res.status(500).json({ error: 'Error accepting issue' });
    }
});

// Deny issue (authorities only)
router.post('/:id/deny', authenticate, isAuthority, async (req, res) => {
    try {
        if (req.user.role !== 'authority') {
            return res.status(403).json({ error: 'Only authorities can deny issues' });
        }
        const { reason } = req.body;
        const issue = await Issue.findById(req.params.id).populate('reportedBy');

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        // Update issue status to denied
        issue.status = 'denied';
        issue.updatedAt = new Date();
        
        // Assign authority if not already assigned
        if (!issue.assignedAuthority) {
            issue.assignedAuthority = req.user._id;
        }

        await issue.save();
        await issue.populate('assignedAuthority', 'name email');

        // Send notification to issue reporter
        if (issue.reportedBy._id.toString() !== req.user._id.toString()) {
            await notifyIssueStatusUpdate(issue, 'denied', req.user);
        }

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'issue_denied',
            entityType: 'Issue',
            entityId: issue._id,
            metadata: { title: issue.title, reason: reason || 'No reason provided' }
        });

        res.json({
            message: 'Issue denied successfully',
            issue,
            reason
        });
    } catch (error) {
        console.error('Deny issue error:', error);
        res.status(500).json({ error: 'Error denying issue' });
    }
});

// Delete issue (creator or admin only)
router.delete('/:id', authenticate, async (req, res) => {
    try {
        const issue = await Issue.findById(req.params.id);
        
        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        // Check if user is reportedBy or admin
        if (issue.reportedBy.toString() !== req.user._id.toString() && req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Not authorized to delete this issue' });
        }

        await Issue.findByIdAndDelete(req.params.id);
        
        res.json({ message: 'Issue deleted successfully' });
    } catch (error) {
        console.error('Delete issue error:', error);
        res.status(500).json({ error: 'Error deleting issue' });
    }
});

// Get comments for an issue
router.get('/:id/comments', async (req, res) => {
    try {
        const issue = await Issue.findById(req.params.id);
        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        const comments = await Comment.find({ issueId: req.params.id })
            .sort({ createdAt: 1 })
            .populate('authorId', 'name avatar role');

        res.json({ comments });
    } catch (error) {
        console.error('Get comments error:', error);
        res.status(500).json({ error: 'Error fetching comments' });
    }
});

// Add comment to an issue
router.post('/:id/comments', authenticate, requireVerification, async (req, res) => {
    try {
        const { body, parentCommentId } = req.body;

        const issue = await Issue.findById(req.params.id);
        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        // If parentCommentId is provided, verify it exists
        if (parentCommentId) {
            const parentComment = await Comment.findById(parentCommentId);
            if (!parentComment) {
                return res.status(404).json({ error: 'Parent comment not found' });
            }
            // Ensure parent comment belongs to the same issue
            if (parentComment.issueId.toString() !== req.params.id) {
                return res.status(400).json({ error: 'Parent comment does not belong to this issue' });
            }
        }

        const comment = new Comment({
            body,
            authorId: req.user._id,
            issueId: req.params.id,
            parentCommentId: parentCommentId || null
        });

        await comment.save();
        await comment.populate('authorId', 'name avatar role');

        // Emit real-time event for comment
        const io = req.app.get('io');
        if (io) {
            io.to(`issue_${issue._id}`).emit('issue_comment_added', {
                issueId: issue._id,
                comment: comment
            });
        }

        res.status(201).json({
            message: 'Comment added successfully',
            comment
        });
    } catch (error) {
        console.error('Add comment error:', error);
        res.status(500).json({ error: 'Error adding comment' });
    }
});

// Get national feed (India-wide issues with special sorting)
router.get('/feed/india', optionalAuth, async (req, res) => {
    try {
        const { filter = 'hot', page = 1, limit = 20 } = req.query;
        const pageNum = parseInt(page);
        const limitNum = parseInt(limit);
        const skip = (pageNum - 1) * limitNum;

        let issues = [];
        let total = 0;

        if (filter === 'hot') {
            // Hot: upvotes * recency (issues created within last 30 days, weighted by recency)
            const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
            
            issues = await Issue.aggregate([
                {
                    $match: {
                        createdAt: { $gte: thirtyDaysAgo }
                    }
                },
                {
                    $addFields: {
                        daysSinceCreation: {
                            $divide: [
                                { $subtract: [new Date(), '$createdAt'] },
                                1000 * 60 * 60 * 24
                            ]
                        }
                    }
                },
                {
                    $addFields: {
                        hotScore: {
                            $divide: [
                                { $add: ['$upvoteCount', 1] },
                                { $add: ['$daysSinceCreation', 2] }
                            ]
                        }
                    }
                },
                { $sort: { hotScore: -1 } },
                { $skip: skip },
                { $limit: limitNum }
            ]);

            total = await Issue.countDocuments({ createdAt: { $gte: thirtyDaysAgo } });

        } else if (filter === 'trending') {
            // Trending: fastest upvote growth in last 24h
            const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
            
            // Get upvotes created in last 24 hours
            const recentUpvotes = await Upvote.aggregate([
                {
                    $match: {
                        createdAt: { $gte: twentyFourHoursAgo }
                    }
                },
                {
                    $group: {
                        _id: '$issueId',
                        recentUpvotes: { $sum: 1 }
                    }
                },
                { $sort: { recentUpvotes: -1 } },
                { $skip: skip },
                { $limit: limitNum }
            ]);

            const issueIds = recentUpvotes.map(item => item._id);
            
            if (issueIds.length > 0) {
                const issuesMap = {};
                const issuesList = await Issue.find({ _id: { $in: issueIds } })
                    .populate('reportedBy', 'displayName username name avatar')
                    .populate('assignedAuthority', 'name');
                
                issuesList.forEach(issue => {
                    issuesMap[issue._id.toString()] = issue;
                });
                
                // Maintain the order from aggregation
                issues = issueIds.map(id => issuesMap[id.toString()]).filter(Boolean);
            }

            total = recentUpvotes.length;

        } else if (filter === 'new') {
            // New: most recent issues
            issues = await Issue.find()
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limitNum)
                .populate('reportedBy', 'displayName username name avatar')
                .populate('assignedAuthority', 'name');

            total = await Issue.countDocuments();

        } else if (filter === 'top') {
            // Top All Time: highest upvote count
            issues = await Issue.find()
                .sort({ upvoteCount: -1 })
                .skip(skip)
                .limit(limitNum)
                .populate('reportedBy', 'displayName username name avatar')
                .populate('assignedAuthority', 'name');

            total = await Issue.countDocuments();

        } else {
            return res.status(400).json({ error: 'Invalid filter. Use: hot, trending, new, or top' });
        }

        // Populate for aggregation results (hot filter)
        if (filter === 'hot' && issues.length > 0) {
            await Issue.populate(issues, [
                { path: 'reportedBy', select: 'displayName username name avatar' },
                { path: 'assignedAuthority', select: 'name' }
            ]);
        }

        res.json({
            issues,
            pagination: {
                page: pageNum,
                limit: limitNum,
                total,
                totalPages: Math.ceil(total / limitNum),
                hasMore: skip + issues.length < total
            },
            filter
        });
    } catch (error) {
        console.error('Get India feed error:', error);
        res.status(500).json({ error: 'Error fetching India feed' });
    }
});

// Generate RTI (Right to Information) draft for an issue
router.get('/:id/rti', authenticate, async (req, res) => {
    try {
        const issue = await Issue.findById(req.params.id)
            .populate('reportedBy', 'displayName username name email')
            .populate('assignedAuthority', 'name email department');

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        // Check if issue is unresolved and older than 30 days
        const daysSinceReported = Math.floor((new Date() - new Date(issue.createdAt)) / (1000 * 60 * 60 * 24));
        
        if (daysSinceReported < 30) {
            return res.status(400).json({ 
                error: 'RTI can only be generated for issues older than 30 days',
                daysSinceReported,
                daysRemaining: 30 - daysSinceReported
            });
        }

        if (issue.status === 'resolved') {
            return res.status(400).json({ 
                error: 'RTI cannot be generated for resolved issues'
            });
        }

        // Generate RTI document
        const rtiDocument = generateRTIDocument(issue, req.user);

        res.json({
            rtiDocument,
            metadata: {
                issueId: issue._id,
                issueTitle: issue.title,
                dateReported: issue.createdAt,
                daysSinceReported,
                currentStatus: issue.status,
                district: issue.district,
                state: issue.state,
                authorityDepartment: issue.assignedAuthority?.department || 'Local Municipal Authority'
            }
        });
    } catch (error) {
        console.error('Generate RTI error:', error);
        res.status(500).json({ error: 'Error generating RTI document' });
    }
});

// Helper function to generate RTI document
function generateRTIDocument(issue, user) {
    const reportedDate = new Date(issue.createdAt).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });

    const currentDate = new Date().toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'long',
        year: 'numeric'
    });

    const daysPending = Math.floor((new Date() - new Date(issue.createdAt)) / (1000 * 60 * 60 * 24));
    const authorityDepartment = issue.assignedAuthority?.department || 'Local Municipal Corporation';

    return `
RIGHT TO INFORMATION ACT, 2005

APPLICATION FOR INFORMATION

Date: ${currentDate}

To,
The Public Information Officer
${authorityDepartment}
${issue.district}, ${issue.state}

Subject: Request for Information under Right to Information Act, 2005

Respected Sir/Madam,

Under the Right to Information Act, 2005, I hereby request the following information:

REFERENCE ISSUE:
Issue Title: ${issue.title}
Category: ${issue.category.toUpperCase()}
Location: ${issue.district}, ${issue.state}
Date Reported: ${reportedDate}
Current Status: ${issue.status.toUpperCase()}
Days Pending: ${daysPending} days

ISSUE DESCRIPTION:
${issue.description}

INFORMATION REQUESTED:

1. Whether this issue/complaint has been officially registered by the department?
   - If yes, provide the registration number and date
   - If no, provide reasons for non-registration

2. What action has been taken or is being taken to address this issue?
   - Provide complete details of actions taken with dates
   - Names and designations of officials assigned to this matter

3. What is the current status of this issue and expected timeline for resolution?
   - Provide detailed status report
   - Expected completion date with justification

4. If no action has been taken:
   - Provide specific reasons for inaction
   - Name and designation of the official responsible for taking action

5. Copies of any inspection reports, surveys, or assessments conducted related to this issue

6. Details of budget allocated and expenses incurred (if any) for addressing this issue

7. Correspondence and communications related to this issue within the department and with other agencies

8. Information regarding any complaints or representations received on this matter from citizens or elected representatives

APPLICANT DETAILS:
Name: ${user.displayName || user.name}
Email: ${user.email}
District: ${user.district || issue.district}
State: ${issue.state}

I am willing to pay the prescribed fee for obtaining this information. Please provide the information within 30 days as mandated under the RTI Act, 2005.

If the information sought does not pertain to your department, please transfer this application to the concerned department under Section 6(3) of the RTI Act and inform me accordingly.

I request that if any of the information is denied, please cite specific provisions of the RTI Act under which the information is being denied.

Thanking you,

Yours faithfully,

${user.displayName || user.name}

--
Generated via JanAwaaz Civic Platform
Issue Reference: ${issue._id}
Platform Registration Date: ${reportedDate}
RTI Generated Date: ${currentDate}

Note: This is a computer-generated draft. Please review and customize as needed before submission.
As per RTI Act 2005, response must be provided within 30 days of receipt.
`.trim();
}

// Recalculate severity scores for all issues (admin only)
router.post('/recalculate-severity', authenticate, async (req, res) => {
    try {
        // Check if user is admin
        if (req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Admin access required' });
        }

        const { recalculateAllSeverityScores } = require('../utils/severity');
        const result = await recalculateAllSeverityScores();

        res.json({
            message: 'Severity scores recalculated successfully',
            result
        });
    } catch (error) {
        console.error('Recalculate severity error:', error);
        res.status(500).json({ error: 'Error recalculating severity scores' });
    }
});

// Track social share
router.post('/:id/share', authenticate, async (req, res) => {
    try {
        const { platform } = req.body;
        const issue = await Issue.findById(req.params.id);

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        if (!platform || !['twitter', 'whatsapp', 'facebook', 'linkedin'].includes(platform)) {
            return res.status(400).json({ error: 'Invalid platform' });
        }

        const socialShare = await SocialShare.create({
            issueId: issue._id,
            userId: req.user._id,
            platform
        });

        res.json({
            message: 'Share tracked successfully',
            socialShare
        });
    } catch (error) {
        console.error('Track share error:', error);
        res.status(500).json({ error: 'Error tracking share' });
    }
});

// Get share statistics for an issue
router.get('/:id/share-stats', async (req, res) => {
    try {
        const issue = await Issue.findById(req.params.id);

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        const shares = await SocialShare.find({ issueId: issue._id });
        
        const stats = {
            total: shares.length,
            byPlatform: {
                twitter: shares.filter(s => s.platform === 'twitter').length,
                whatsapp: shares.filter(s => s.platform === 'whatsapp').length,
                facebook: shares.filter(s => s.platform === 'facebook').length,
                linkedin: shares.filter(s => s.platform === 'linkedin').length
            }
        };

        res.json(stats);
    } catch (error) {
        console.error('Get share stats error:', error);
        res.status(500).json({ error: 'Error fetching share statistics' });
    }
});

// POST /:id/flag - Flag an issue as inappropriate
router.post('/:id/flag', authenticate, async (req, res) => {
    try {
        const { reason } = req.body;
        const issue = await Issue.findById(req.params.id);

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        // User cannot flag their own issue
        if (issue.reportedBy.toString() === req.user._id.toString()) {
            return res.status(403).json({ error: 'You cannot flag your own issue' });
        }

        issue.isFlagged = true;
        issue.flagReason = reason || 'No reason provided';
        await issue.save();

        // Audit log
        await createAuditLog({
            actorId: req.user._id,
            action: 'issue_flagged',
            entityType: 'Issue',
            entityId: issue._id,
            metadata: { title: issue.title, reason: reason || 'No reason provided' }
        });

        res.json({
            message: 'Issue flagged for moderation',
            issue: {
                _id: issue._id,
                isFlagged: issue.isFlagged
            }
        });
    } catch (error) {
        console.error('Flag issue error:', error);
        res.status(500).json({ error: 'Error flagging issue' });
    }
});

// POST /:id/follow - Follow/Unfollow an issue
router.post('/:id/follow', authenticate, requireVerification, async (req, res) => {
    try {
        const issue = await Issue.findById(req.params.id);

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        const existingFollower = await IssueFollower.findOne({
            issueId: issue._id,
            userId: req.user._id
        });

        if (existingFollower) {
            // Unfollow
            await IssueFollower.deleteOne({ _id: existingFollower._id });
            res.json({
                message: 'Issue unfollowed',
                isFollowing: false
            });
        } else {
            // Follow
            await IssueFollower.create({
                issueId: issue._id,
                userId: req.user._id
            });
            res.json({
                message: 'Issue followed. You will receive notifications for updates.',
                isFollowing: true
            });
        }
    } catch (error) {
        console.error('Follow issue error:', error);
        res.status(500).json({ error: 'Error following/unfollowing issue' });
    }
});

// POST /:id/update - Post an update on an issue (authority only)
router.post('/:id/update', authenticate, isAuthority, async (req, res) => {
    try {
        const { content, mediaUrl } = req.body;
        const issue = await Issue.findById(req.params.id);

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        if (!content || content.trim().length === 0) {
            return res.status(400).json({ error: 'Update content is required' });
        }

        // Check if the authority is assigned to this issue
        if (issue.assignedAuthority?.toString() !== req.user._id.toString()) {
            return res.status(403).json({ error: 'Only the assigned authority can post updates' });
        }

        const authority = await Authority.findOne({ userId: req.user._id });
        if (!authority) {
            return res.status(404).json({ error: 'Authority profile not found' });
        }

        const update = await IssueUpdate.create({
            issueId: issue._id,
            postedBy: authority._id,
            content,
            mediaUrl: mediaUrl || null
        });

        await update.populate('postedBy', 'userId');

        // Emit real-time event for issue update
        const io = req.app.get('io');
        if (io) {
            io.to(`issue_${issue._id}`).emit('issue_update_posted', {
                issueId: issue._id,
                update: update
            });
        }

        // Notify all followers
        const followers = await IssueFollower.find({ issueId: issue._id });
        for (const follower of followers) {
            // Don't notify the authority who posted the update
            if (follower.userId.toString() !== req.user._id.toString()) {
                await Notification.create({
                    recipientId: follower.userId,
                    type: 'issue_update',
                    title: 'Issue Update',
                    message: `An authority posted an update on an issue you're following`,
                    link: `/issue.html?id=${issue._id}`,
                    metadata: {
                        issueId: issue._id,
                        issueTitle: issue.title,
                        updateContent: content.substring(0, 100)
                    }
                });
            }
        }

        res.status(201).json({
            message: 'Update posted successfully',
            update
        });
    } catch (error) {
        console.error('Post update error:', error);
        res.status(500).json({ error: 'Error posting update' });
    }
});

// GET /:id/updates - Get all updates for an issue
router.get('/:id/updates', async (req, res) => {
    try {
        const issue = await Issue.findById(req.params.id);

        if (!issue) {
            return res.status(404).json({ error: 'Issue not found' });
        }

        const updates = await IssueUpdate.find({ issueId: issue._id })
            .populate({
                path: 'postedBy',
                populate: {
                    path: 'userId',
                    select: 'displayName username avatar'
                }
            })
            .sort({ createdAt: -1 });

        res.json({ updates, count: updates.length });
    } catch (error) {
        console.error('Get updates error:', error);
        res.status(500).json({ error: 'Error fetching updates' });
    }
});

module.exports = router;
