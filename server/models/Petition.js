const mongoose = require('mongoose');

const petitionSchema = new mongoose.Schema({
    issueId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Issue',
        required: true,
        unique: true
    },
    status: {
        type: String,
        enum: ['pending', 'submitted', 'under_review', 'accepted', 'rejected'],
        default: 'pending'
    },
    submittedTo: {
        type: String,
        default: null
    },
    upvoteCountAtCreation: {
        type: Number,
        default: 0
    },
    petitionDocument: {
        title: String,
        description: String,
        district: String,
        state: String,
        category: String,
        upvoteCount: Number,
        dateReported: Date
    },
    submissionDate: {
        type: Date,
        default: null
    },
    createdAt: {
        type: Date,
        default: Date.now
    },
    updatedAt: {
        type: Date,
        default: Date.now
    }
});

// Indexes
petitionSchema.index({ issueId: 1 });
petitionSchema.index({ status: 1 });
petitionSchema.index({ createdAt: -1 });

// Update timestamp on save
petitionSchema.pre('save', function(next) {
    this.updatedAt = Date.now();
    next();
});

module.exports = mongoose.model('Petition', petitionSchema);
