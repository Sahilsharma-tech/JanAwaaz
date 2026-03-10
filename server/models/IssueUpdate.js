const mongoose = require('mongoose');

const issueUpdateSchema = new mongoose.Schema({
    issueId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Issue',
        required: true
    },
    postedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Authority',
        required: true
    },
    content: {
        type: String,
        required: [true, 'Update content is required'],
        maxlength: 1000
    },
    mediaUrl: {
        type: String,
        default: null
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Indexes for performance
issueUpdateSchema.index({ issueId: 1, createdAt: -1 });
issueUpdateSchema.index({ postedBy: 1 });

module.exports = mongoose.model('IssueUpdate', issueUpdateSchema);
