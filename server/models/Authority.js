const mongoose = require('mongoose');

const authoritySchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        unique: true
    },
    designation: {
        type: String,
        trim: true
    },
    department: {
        type: String,
        trim: true
    },
    jurisdictionDistrict: {
        type: String,
        trim: true
    },
    jurisdictionState: {
        type: String,
        trim: true
    },
    issuesAccepted: {
        type: Number,
        default: 0
    },
    issuesResolved: {
        type: Number,
        default: 0
    },
    averageRating: {
        type: Number,
        default: 0,
        min: 0,
        max: 5
    },
    badge: {
        type: String,
        enum: ['gold', 'silver', 'bronze', 'none'],
        default: 'none'
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// Indexes for performance
authoritySchema.index({ userId: 1 });
authoritySchema.index({ jurisdictionDistrict: 1 });
authoritySchema.index({ jurisdictionState: 1 });
authoritySchema.index({ department: 1 });

module.exports = mongoose.model('Authority', authoritySchema);
