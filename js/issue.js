// Issue detail page logic
// API_URL is defined in auth.js
let currentUser = null;
let currentIssue = null;
let issueMap = null;

// Get issue ID from URL
function getIssueId() {
    const pathParts = window.location.pathname.split('/');
    return pathParts[pathParts.length - 1];
}

// Initialize issue page
async function initIssuePage() {
    currentUser = await checkAuth();
    
    // Update navigation
    await updateNavigation();
    
    const issueId = getIssueId();
    await loadIssue(issueId);
    await loadComments(issueId);
    setupEventListeners();
}

// Load issue details
async function loadIssue(issueId) {
    try {
        const headers = {};
        if (currentUser) {
            headers['Authorization'] = `Bearer ${getToken()}`;
        }

        const response = await fetch(`${API_URL}/issues/${issueId}`, { headers });

        if (!response.ok) throw new Error('Issue not found');

        const data = await response.json();
        currentIssue = data.issue;
        const hasUpvoted = data.hasUpvoted;
        
        displayIssue(currentIssue, hasUpvoted);
        
        document.getElementById('loadingIndicator').style.display = 'none';
        document.getElementById('issueContent').style.display = 'block';
    } catch (error) {
        console.error('Error loading issue:', error);
        document.getElementById('loadingIndicator').innerHTML = 
            '<p class="error-message show">Failed to load issue. It may have been deleted.</p>';
    }
}

// Display issue details
function displayIssue(issue, hasUpvoted = false) {
    // Update page title
    document.title = `${issue.title} - JanAwaaz`;
    
    // Header
    document.getElementById('issueCategoryBadge').textContent = issue.category.toUpperCase();
    document.getElementById('issueTitle').textContent = issue.title;
    
    // Make author name clickable
    const authorElement = document.getElementById('issueAuthor');
    const authorName = issue.reportedBy?.displayName || issue.reportedBy?.name || 'Anonymous';
    const authorUsername = issue.reportedBy?.username;
    
    if (authorUsername) {
        authorElement.innerHTML = `By <a href="/profile/${authorUsername}" class="issue-author-link">${authorName}</a>`;
    } else {
        authorElement.textContent = `By ${authorName}`;
    }
    
    document.getElementById('issueDate').textContent = formatDate(issue.createdAt);
    document.getElementById('issueDistrict').textContent = issue.district;

    // Status
    const statusBadge = document.getElementById('issueStatus');
    statusBadge.textContent = issue.status.replace('-', ' ').toUpperCase();
    statusBadge.className = `status-badge status-${issue.status}`;

    // Images - Media Gallery
    const imagesContainer = document.getElementById('issueImages');
    if (issue.images && issue.images.length > 0) {
        imagesContainer.innerHTML = `
            <div class="media-gallery">
                ${issue.images.map((img, index) => `
                    <div class="media-gallery-item" onclick="openMediaModal(${index})">
                        <img src="${img.url}" alt="Issue media ${index + 1}" loading="lazy">
                    </div>
                `).join('')}
            </div>
        `;
        imagesContainer.style.display = 'block';
        
        // Store images globally for modal access
        window.currentIssueImages = issue.images;
    } else if (issue.mediaUrl) {
        // Fallback for old mediaUrl field
        imagesContainer.innerHTML = `
            <div class="media-gallery">
                <div class="media-gallery-item" onclick="openMediaModal(0)">
                    <img src="${issue.mediaUrl}" alt="Issue media" loading="lazy">
                </div>
            </div>
        `;
        imagesContainer.style.display = 'block';
        window.currentIssueImages = [{ url: issue.mediaUrl }];
    } else {
        imagesContainer.style.display = 'none';
        window.currentIssueImages = [];
    }

    // Description
    document.getElementById('issueDescription').textContent = issue.description;

    // Location
    if (issue.district && issue.state) {
        document.getElementById('issueAddress').textContent = `${issue.district}, ${issue.state}`;
    }
    
    // Initialize map
    if (issue.latitude && issue.longitude) {
        setTimeout(() => {
            issueMap = initMap('issueMap', [issue.longitude, issue.latitude], 14);
            addMarker(issueMap, [issue.longitude, issue.latitude]);
        }, 300);
    }

    // Voting
    const upvoteBtn = document.getElementById('upvoteBtn');
    document.getElementById('upvoteCount').textContent = issue.upvoteCount;
    
    // Check if user is the creator of the issue
    const isCreator = currentUser && currentUser.id === issue.reportedBy?._id;
    
    if (!currentUser) {
        // Disable upvote button if not logged in
        upvoteBtn.disabled = true;
        upvoteBtn.classList.add('disabled');
        upvoteBtn.title = 'Please login to upvote';
    } else if (isCreator) {
        // Disable upvote button for issue creator
        upvoteBtn.disabled = true;
        upvoteBtn.classList.add('disabled');
        upvoteBtn.title = 'You cannot upvote your own issue';
    } else if (hasUpvoted) {
        upvoteBtn.classList.add('upvoted');
    }
    
    // Hide comment section if not logged in
    const commentForm = document.getElementById('addCommentForm');
    if (!currentUser && commentForm) {
        commentForm.innerHTML = '<p class="info-message">Please <a href="/login">login</a> to comment on this issue.</p>';
    }

    // Sidebar
    document.getElementById('sidebarStatus').textContent = issue.status.replace('-', ' ').toUpperCase();
    document.getElementById('sidebarCategory').textContent = issue.category.toUpperCase();
    document.getElementById('sidebarDistrict').textContent = issue.district;
    document.getElementById('sidebarDate').textContent = formatDate(issue.createdAt);

    if (issue.assignedAuthority) {
        document.getElementById('assignedToItem').style.display = 'block';
        document.getElementById('assignedTo').textContent = issue.assignedAuthority.name;
    }

    // Authority controls
    if (currentUser && currentUser.role === 'authority') {
        document.getElementById('authorityControls').style.display = 'block';
        document.getElementById('statusSelect').value = issue.status;
        
        // Hide quick actions if issue is not pending
        if (issue.status !== 'pending') {
            const quickActions = document.getElementById('quickActions');
            if (quickActions) quickActions.style.display = 'none';
        }
    }

    // Delete button (for creator or admin)
    if (currentUser && (currentUser.id === issue.reportedBy?._id || currentUser.role === 'admin')) {
        document.getElementById('deleteIssueBtn').style.display = 'block';
    }
    
    // Petition status
    if (issue.isPetition) {
        document.getElementById('petitionStatus').style.display = 'block';
    }
    
    // RTI Generator - show if issue is unresolved and older than 30 days
    const daysSinceReported = Math.floor((new Date() - new Date(issue.createdAt)) / (1000 * 60 * 60 * 24));
    if (currentUser && issue.status !== 'resolved' && daysSinceReported >= 30) {
        document.getElementById('rtiGenerator').style.display = 'block';
    }
    
    // Rating section - show if issue is resolved and user is the reporter
    if (currentUser && issue.status === 'resolved' && currentUser.id === issue.reportedBy?._id && issue.assignedAuthority) {
        checkAndShowRating(issue._id);
    }
    
    // Load share statistics
    loadShareStats(issue._id);
}

// Display comments
async function loadComments(issueId) {
    try {
        const response = await fetch(`${API_URL}/issues/${issueId}/comments`);
        if (!response.ok) throw new Error('Failed to load comments');
        
        const data = await response.json();
        displayComments(data.comments);
    } catch (error) {
        console.error('Error loading comments:', error);
    }
}

function displayComments(comments) {
    const commentsList = document.getElementById('commentsList');
    
    if (!comments || comments.length === 0) {
        commentsList.innerHTML = '<p class="no-issues">No comments yet. Be the first to comment!</p>';
        return;
    }

    // Separate top-level comments and replies
    const topLevelComments = comments.filter(c => !c.parentCommentId);
    const repliesMap = {};
    
    comments.forEach(comment => {
        if (comment.parentCommentId) {
            if (!repliesMap[comment.parentCommentId]) {
                repliesMap[comment.parentCommentId] = [];
            }
            repliesMap[comment.parentCommentId].push(comment);
        }
    });

    // Render comments with threading
    commentsList.innerHTML = topLevelComments.map(comment => 
        renderComment(comment, repliesMap)
    ).join('');
    
    // Add event listeners for reply buttons
    document.querySelectorAll('.reply-btn').forEach(btn => {
        btn.addEventListener('click', handleReplyClick);
    });
}

function renderComment(comment, repliesMap, isReply = false) {
    const replies = repliesMap[comment._id] || [];
    const isOfficial = comment.authorId?.role === 'authority' || comment.authorId?.role === 'admin';
    const authorName = comment.authorId?.displayName || comment.authorId?.name || 'Anonymous';
    const authorUsername = comment.authorId?.username;
    
    return `
        <div class="comment ${isReply ? 'comment-reply' : ''} ${isOfficial ? 'comment-official' : ''}" data-comment-id="${comment._id}" id="comment-${comment._id}">
            <div class="comment-header">
                <span class="comment-author">
                    ${authorUsername ? `<a href="/profile/${authorUsername}">${authorName}</a>` : authorName}
                    ${isOfficial ? `<span class="badge">Official</span>` : ''}
                </span>
                <span class="comment-date">${getTimeAgo(comment.createdAt)}</span>
            </div>
            <div class="comment-body">${escapeHtml(comment.body)}</div>
            <div class="comment-actions">
                <button class="reply-btn" data-comment-id="${comment._id}" data-author-name="${authorName}">
                    <span>💬</span> Reply
                </button>
                <a href="/comment/${comment._id}" class="comment-link-btn" style="color: var(--text-secondary); text-decoration: none; font-size: 0.875rem; padding: 4px 8px;">
                    <span>🔗</span> Link
                </a>
            </div>
            ${replies.length > 0 ? `
                <div class="comment-replies">
                    ${replies.map(reply => renderComment(reply, repliesMap, true)).join('')}
                </div>
            ` : ''}
        </div>
    `;
}

// Escape HTML to prevent XSS
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Setup event listeners
function setupEventListeners() {
    // Upvote button
    document.getElementById('upvoteBtn')?.addEventListener('click', handleUpvote);

    // Add comment form
    document.getElementById('addCommentForm')?.addEventListener('submit', handleAddComment);

    // Update status (authority)
    document.getElementById('updateStatusBtn')?.addEventListener('click', handleUpdateStatus);
    
    // Accept issue (authority)
    document.getElementById('acceptBtn')?.addEventListener('click', handleAcceptIssue);
    
    // View petition button
    document.getElementById('viewPetitionBtn')?.addEventListener('click', handleViewPetition);
    
    // Generate RTI button
    document.getElementById('generateRTIBtn')?.addEventListener('click', handleGenerateRTI);
    
    // Deny issue (authority)
    document.getElementById('denyBtn')?.addEventListener('click', handleDenyIssue);

    // Delete issue
    document.getElementById('deleteIssueBtn')?.addEventListener('click', handleDeleteIssue);
    
    // Rating form
    document.getElementById('ratingForm')?.addEventListener('submit', handleSubmitRating);

    // Share buttons
    const shareButtons = document.querySelectorAll('.share-btn');
    shareButtons.forEach(btn => {
        btn.addEventListener('click', () => handleShare(btn.dataset.platform));
    });
}

// Handle upvote
async function handleUpvote() {
    if (!currentUser) {
        alert('Please login to upvote');
        window.location.href = '/login';
        return;
    }
    
    // Check if user is verified
    if (!currentUser.isAadhaarVerified && !currentUser.isVerified) {
        if (typeof showVerificationRequiredModal === 'function') {
            showVerificationRequiredModal();
        } else {
            alert('You must verify your identity to upvote. Please visit the verification page.');
            window.location.href = '/verify';
        }
        return;
    }

    try {
        const response = await fetch(`${API_URL}/issues/${currentIssue._id}/upvote`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });

        const data = await response.json();

        if (!response.ok) {
            // Show specific error message
            alert(data.error || 'Failed to upvote');
            return;
        }
        
        // Update UI
        document.getElementById('upvoteCount').textContent = data.upvoteCount;
        const upvoteBtn = document.getElementById('upvoteBtn');
        
        if (data.hasUpvoted) {
            upvoteBtn.classList.add('upvoted');
        } else {
            upvoteBtn.classList.remove('upvoted');
        }
        
        // Show petition notification if created
        if (data.petitionCreated) {
            alert('🎉 Congratulations! This issue has reached 10,000 upvotes and has been converted to a PETITION!');
            // Reload to show petition status
            setTimeout(() => window.location.reload(), 1500);
        }
    } catch (error) {
        console.error('Upvote error:', error);
        alert('Failed to upvote');
    }
}

// Handle add comment
async function handleAddComment(e) {
    e.preventDefault();

    if (!currentUser) {
        alert('Please login to comment');
        window.location.href = '/login';
        return;
    }
    
    // Check if user is verified
    if (!currentUser.isAadhaarVerified && !currentUser.isVerified) {
        if (typeof showVerificationRequiredModal === 'function') {
            showVerificationRequiredModal();
        } else {
            alert('You must verify your identity to comment. Please visit the verification page.');
            window.location.href = '/verify';
        }
        return;
    }

    const input = document.getElementById('commentInput');
    const body = input.value.trim();
    const parentCommentId = input.dataset.parentCommentId || null;

    if (!body) return;

    try {
        const response = await fetch(`${API_URL}/issues/${currentIssue._id}/comments`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${getToken()}`
            },
            body: JSON.stringify({
                body,
                parentCommentId
            })
        });

        if (!response.ok) throw new Error('Failed to add comment');

        // Clear form
        input.value = '';
        delete input.dataset.parentCommentId;
        document.getElementById('replyingTo')?.remove();
        
        // Reload comments
        await loadComments(currentIssue._id);
    } catch (error) {
        console.error('Error adding comment:', error);
        alert('Failed to add comment');
    }
}

// Handle reply button click
function handleReplyClick(e) {
    const btn = e.currentTarget;
    const commentId = btn.dataset.commentId;
    const authorName = btn.dataset.authorName;
    
    const input = document.getElementById('commentInput');
    input.dataset.parentCommentId = commentId;
    input.placeholder = `Replying to ${authorName}...`;
    input.focus();
    
    // Show reply indicator
    let indicator = document.getElementById('replyingTo');
    if (!indicator) {
        indicator = document.createElement('div');
        indicator.id = 'replyingTo';
        indicator.className = 'replying-indicator';
        input.parentElement.insertBefore(indicator, input);
    }
    indicator.innerHTML = `
        Replying to <strong>${authorName}</strong>
        <button type="button" class="cancel-reply" onclick="cancelReply()">✕</button>
    `;
}

// Cancel reply
function cancelReply() {
    const input = document.getElementById('commentInput');
    delete input.dataset.parentCommentId;
    input.placeholder = 'Add a comment...';
    document.getElementById('replyingTo')?.remove();
}

// Expose cancelReply to global scope for inline onclick
window.cancelReply = cancelReply;

// Handle update status (authority)
async function handleUpdateStatus() {
    const status = document.getElementById('statusSelect').value;

    try {
        const response = await fetch(`${API_URL}/issues/${currentIssue._id}/status`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${getToken()}`
            },
            body: JSON.stringify({ status })
        });

        if (!response.ok) throw new Error('Failed to update status');

        alert('Status updated successfully');
        window.location.reload();
    } catch (error) {
        console.error('Update status error:', error);
        alert('Failed to update status');
    }
}

// Handle accept issue (authority)
async function handleAcceptIssue() {
    if (!confirm('Are you sure you want to accept this issue?')) {
        return;
    }

    try {
        const response = await fetch(`${API_URL}/issues/${currentIssue._id}/accept`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || 'Failed to accept issue');
        }

        alert('Issue accepted successfully');
        window.location.reload();
    } catch (error) {
        console.error('Accept issue error:', error);
        alert(error.message || 'Failed to accept issue');
    }
}

// Handle deny issue (authority)
async function handleDenyIssue() {
    const reason = prompt('Please provide a reason for denying this issue:');
    
    if (!reason) {
        alert('A reason is required to deny an issue.');
        return;
    }

    try {
        const response = await fetch(`${API_URL}/issues/${currentIssue._id}/deny`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${getToken()}`
            },
            body: JSON.stringify({ reason })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || 'Failed to deny issue');
        }

        alert('Issue denied successfully');
        window.location.reload();
    } catch (error) {
        console.error('Deny issue error:', error);
        alert(error.message || 'Failed to deny issue');
    }
}

// Handle delete issue
async function handleDeleteIssue() {
    if (!confirm('Are you sure you want to delete this issue?')) {
        return;
    }

    try {
        const response = await fetch(`${API_URL}/issues/${currentIssue._id}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });

        if (!response.ok) throw new Error('Failed to delete issue');

        alert('Issue deleted successfully');
        window.location.href = '/district';
    } catch (error) {
        console.error('Delete issue error:', error);
        alert('Failed to delete issue');
    }
}

// Utility function to format dates
function formatDate(dateString) {
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = Math.abs(now - date);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays} days ago`;
    
    return date.toLocaleDateString();
}

// Get time ago string
function getTimeAgo(dateString) {
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = now - date;
    const diffMinutes = Math.floor(diffTime / (1000 * 60));
    const diffHours = Math.floor(diffTime / (1000 * 60 * 60));
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
    const diffWeeks = Math.floor(diffDays / 7);
    const diffMonths = Math.floor(diffDays / 30);

    if (diffMinutes < 1) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes} ${diffMinutes === 1 ? 'minute' : 'minutes'} ago`;
    if (diffHours < 24) return `${diffHours} ${diffHours === 1 ? 'hour' : 'hours'} ago`;
    if (diffDays < 7) return `${diffDays} ${diffDays === 1 ? 'day' : 'days'} ago`;
    if (diffWeeks < 4) return `${diffWeeks} ${diffWeeks === 1 ? 'week' : 'weeks'} ago`;
    if (diffMonths < 12) return `${diffMonths} ${diffMonths === 1 ? 'month' : 'months'} ago`;
    
    return date.toLocaleDateString();
}

// Check if rating exists, show form or display rating
async function checkAndShowRating(issueId) {
    try {
        const response = await fetch(`${API_URL}/ratings/issue/${issueId}`);
        
        if (response.ok) {
            const data = await response.json();
            displayExistingRating(data.rating);
        } else {
            // No rating found, show rating form
            document.getElementById('ratingSection').style.display = 'block';
        }
    } catch (error) {
        console.error('Error checking rating:', error);
        // Show form on error
        document.getElementById('ratingSection').style.display = 'block';
    }
}

// Display existing rating
function displayExistingRating(rating) {
    document.getElementById('existingRating').style.display = 'block';
    
    // Display star ratings
    document.getElementById('displaySpeed').innerHTML = getStarDisplay(rating.speedScore);
    document.getElementById('displayEfficiency').innerHTML = getStarDisplay(rating.efficiencyScore);
    document.getElementById('displaySatisfaction').innerHTML = getStarDisplay(rating.satisfactionScore);
    
    // Display comment if exists
    if (rating.comment) {
        document.getElementById('displayComment').innerHTML = `<p><strong>Comment:</strong> ${escapeHtml(rating.comment)}</p>`;
    }
}

// Generate star display HTML
function getStarDisplay(score) {
    let stars = '';
    for (let i = 1; i <= 5; i++) {
        stars += i <= score ? '★' : '☆';
    }
    return `${stars} (${score}/5)`;
}

// Handle rating form submission
async function handleSubmitRating(e) {
    e.preventDefault();
    
    const speedScore = parseInt(document.querySelector('input[name="speedScore"]:checked')?.value);
    const efficiencyScore = parseInt(document.querySelector('input[name="efficiencyScore"]:checked')?.value);
    const satisfactionScore = parseInt(document.querySelector('input[name="satisfactionScore"]:checked')?.value);
    const comment = document.getElementById('ratingComment').value.trim();
    
    if (!speedScore || !efficiencyScore || !satisfactionScore) {
        alert('Please provide all ratings');
        return;
    }
    
    const errorDiv = document.getElementById('ratingError');
    errorDiv.textContent = '';
    errorDiv.classList.remove('show');
    
    try {
        const response = await fetch(`${API_URL}/ratings`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${getToken()}`
            },
            body: JSON.stringify({
                issueId: currentIssue._id,
                speedScore,
                efficiencyScore,
                satisfactionScore,
                comment
            })
        });
        
        const data = await response.json();
        
        if (!response.ok) {
            throw new Error(data.error || 'Failed to submit rating');
        }
        
        // Hide form and show success message
        document.getElementById('ratingSection').style.display = 'none';
        alert('Thank you for rating the authority!');
        
        // Display the submitted rating
        displayExistingRating(data.rating);
    } catch (error) {
        console.error('Error submitting rating:', error);
        errorDiv.textContent = error.message;
        errorDiv.classList.add('show');
    }
}

// Handle view petition
async function handleViewPetition(e) {
    e.preventDefault();
    
    if (!currentIssue) return;
    
    try {
        const response = await fetch(`${API_URL}/petitions/issue/${currentIssue._id}`, {
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) {
            throw new Error('Failed to load petition');
        }
        
        const data = await response.json();
        const petition = data.petition;
        
        // Fetch petition document
        const docResponse = await fetch(`${API_URL}/petitions/${petition._id}/document`, {
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!docResponse.ok) {
            throw new Error('Failed to load petition document');
        }
        
        const docData = await docResponse.json();
        
        // Display petition in a modal or new window
        const petitionWindow = window.open('', '_blank');
        petitionWindow.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>Petition - ${currentIssue.title}</title>
                <style>
                    body {
                        font-family: 'Times New Roman', serif;
                        max-width: 800px;
                        margin: 40px auto;
                        padding: 20px;
                        line-height: 1.6;
                    }
                    h1 { text-align: center; border-bottom: 2px solid #000; padding-bottom: 10px; }
                    .metadata { background: #f5f5f5; padding: 15px; margin: 20px 0; }
                    .document { white-space: pre-wrap; }
                    .actions { margin-top: 30px; text-align: center; }
                    button { padding: 10px 20px; margin: 0 10px; font-size: 16px; cursor: pointer; }
                </style>
            </head>
            <body>
                <h1>PETITION DOCUMENT</h1>
                <div class="metadata">
                    <strong>Issue:</strong> ${docData.metadata.issueTitle}<br>
                    <strong>Location:</strong> ${docData.metadata.district}, ${docData.metadata.state}<br>
                    <strong>Upvotes:</strong> ${docData.metadata.upvoteCount.toLocaleString('en-IN')}<br>
                    <strong>Date Reported:</strong> ${new Date(docData.metadata.dateReported).toLocaleDateString('en-IN')}<br>
                    <strong>Petition ID:</strong> ${petition._id}
                </div>
                <div class="document">${docData.petitionDocument}</div>
                <div class="actions">
                    <button onclick="window.print()">🖨️ Print</button>
                    <button onclick="window.close()">Close</button>
                </div>
            </body>
            </html>
        `);
    } catch (error) {
        console.error('Error viewing petition:', error);
        alert('Failed to load petition: ' + error.message);
    }
}

// Handle generate RTI
async function handleGenerateRTI() {
    if (!currentIssue || !currentUser) return;
    
    const btn = document.getElementById('generateRTIBtn');
    btn.disabled = true;
    btn.textContent = '⏳ Generating...';
    
    try {
        const response = await fetch(`${API_URL}/issues/${currentIssue._id}/rti`, {
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) {
            const data = await response.json();
            throw new Error(data.error || 'Failed to generate RTI');
        }
        
        const data = await response.json();
        
        // Display RTI in a new window
        const rtiWindow = window.open('', '_blank');
        rtiWindow.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>RTI Application - ${currentIssue.title}</title>
                <style>
                    body {
                        font-family: 'Times New Roman', serif;
                        max-width: 800px;
                        margin: 40px auto;
                        padding: 20px;
                        line-height: 1.8;
                    }
                    h1 { text-align: center; border-bottom: 3px solid #000; padding-bottom: 15px; }
                    .metadata { 
                        background: #fffacd; 
                        padding: 15px; 
                        margin: 20px 0; 
                        border-left: 4px solid #ffa500;
                    }
                    .document { white-space: pre-wrap; text-align: justify; }
                    .actions { 
                        margin-top: 30px; 
                        text-align: center; 
                        padding: 20px;
                        background: #f0f0f0;
                        border-radius: 8px;
                    }
                    button { 
                        padding: 12px 24px; 
                        margin: 0 10px; 
                        font-size: 16px; 
                        cursor: pointer;
                        border: none;
                        border-radius: 4px;
                        font-weight: bold;
                    }
                    .print-btn { background: #4CAF50; color: white; }
                    .close-btn { background: #999; color: white; }
                    .note { color: #d00; font-weight: bold; margin-top: 20px; padding: 10px; background: #fee; }
                </style>
            </head>
            <body>
                <h1>RIGHT TO INFORMATION APPLICATION</h1>
                <div class="metadata">
                    <strong>📋 Issue:</strong> ${data.metadata.issueTitle}<br>
                    <strong>📍 Location:</strong> ${data.metadata.district}, ${data.metadata.state}<br>
                    <strong>📅 Reported On:</strong> ${new Date(data.metadata.dateReported).toLocaleDateString('en-IN')}<br>
                    <strong>⏰ Days Pending:</strong> ${data.metadata.daysSinceReported} days<br>
                    <strong>🏛️ Department:</strong> ${data.metadata.authorityDepartment}<br>
                    <strong>🔖 Reference:</strong> ${data.metadata.issueId}
                </div>
                <div class="document">${data.rtiDocument}</div>
                <div class="note">
                    ⚠️ IMPORTANT: Please review and customize this draft before submission. 
                    Add your postal address and contact details as required by your local RTI office.
                </div>
                <div class="actions">
                    <button class="print-btn" onclick="window.print()">🖨️ Print RTI Application</button>
                    <button class="close-btn" onclick="window.close()">Close</button>
                </div>
            </body>
            </html>
        `);
    } catch (error) {
        console.error('Error generating RTI:', error);
        alert('Failed to generate RTI: ' + error.message);
    } finally {
        btn.disabled = false;
        btn.textContent = '📄 Generate RTI Application';
    }
}

// Handle social share
async function handleShare(platform) {
    if (!currentIssue) return;

    const issueUrl = window.location.href;
    const shareText = `${currentIssue.title} - ${currentIssue.district}, ${currentIssue.category}`;
    
    let shareUrl = '';
    
    switch (platform) {
        case 'twitter':
            shareUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(issueUrl)}`;
            break;
        case 'whatsapp':
            shareUrl = `https://wa.me/?text=${encodeURIComponent(shareText + ' ' + issueUrl)}`;
            break;
        case 'facebook':
            shareUrl = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(issueUrl)}`;
            break;
        case 'linkedin':
            shareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(issueUrl)}`;
            break;
        default:
            return;
    }

    // Open share window
    window.open(shareUrl, '_blank', 'width=600,height=400');

    // Track share if user is logged in
    if (currentUser) {
        try {
            await fetch(`${API_URL}/issues/${currentIssue._id}/share`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${getToken()}`
                },
                body: JSON.stringify({ platform })
            });
            
            // Reload share stats
            await loadShareStats(currentIssue._id);
        } catch (error) {
            console.error('Error tracking share:', error);
        }
    }
}

// Load share statistics
async function loadShareStats(issueId) {
    try {
        const response = await fetch(`${API_URL}/issues/${issueId}/share-stats`);
        
        if (response.ok) {
            const stats = await response.json();
            const totalShares = stats.total;
            document.getElementById('totalShares').textContent = 
                `${totalShares} ${totalShares === 1 ? 'share' : 'shares'}`;
        }
    } catch (error) {
        console.error('Error loading share stats:', error);
    }
}

// Media Gallery Modal Functions
let currentMediaIndex = 0;
window.currentIssueImages = [];

function openMediaModal(index) {
    currentMediaIndex = index;
    const modal = document.getElementById('mediaModal');
    const modalContent = document.getElementById('mediaModalContent');
    const counter = document.getElementById('mediaModalCounter');
    
    if (!window.currentIssueImages || window.currentIssueImages.length === 0) {
        return;
    }
    
    const media = window.currentIssueImages[currentMediaIndex];
    
    // Determine if it's a video or image
    const isVideo = media.url && (
        media.url.includes('.mp4') || 
        media.url.includes('.webm') || 
        media.url.includes('.ogg') ||
        media.url.includes('video')
    );
    
    if (isVideo) {
        modalContent.innerHTML = `
            <video controls autoplay>
                <source src="${media.url}" type="video/mp4">
                Your browser does not support the video tag.
            </video>
        `;
    } else {
        modalContent.innerHTML = `<img src="${media.url}" alt="Issue media">`;
    }
    
    counter.textContent = `${currentMediaIndex + 1} / ${window.currentIssueImages.length}`;
    modal.classList.add('active');
    
    // Hide navigation arrows if only one image
    const prevBtn = document.querySelector('.media-modal-prev');
    const nextBtn = document.querySelector('.media-modal-next');
    if (window.currentIssueImages.length <= 1) {
        prevBtn.style.display = 'none';
        nextBtn.style.display = 'none';
    } else {
        prevBtn.style.display = 'flex';
        nextBtn.style.display = 'flex';
    }
    
    // Prevent body scroll when modal is open
    document.body.style.overflow = 'hidden';
}

function closeMediaModal() {
    const modal = document.getElementById('mediaModal');
    modal.classList.remove('active');
    document.body.style.overflow = 'auto';
}

function changeMedia(direction) {
    if (!window.currentIssueImages || window.currentIssueImages.length === 0) {
        return;
    }
    
    currentMediaIndex += direction;
    
    // Loop around
    if (currentMediaIndex < 0) {
        currentMediaIndex = window.currentIssueImages.length - 1;
    } else if (currentMediaIndex >= window.currentIssueImages.length) {
        currentMediaIndex = 0;
    }
    
    const modalContent = document.getElementById('mediaModalContent');
    const counter = document.getElementById('mediaModalCounter');
    const media = window.currentIssueImages[currentMediaIndex];
    
    const isVideo = media.url && (
        media.url.includes('.mp4') || 
        media.url.includes('.webm') || 
        media.url.includes('.ogg') ||
        media.url.includes('video')
    );
    
    if (isVideo) {
        modalContent.innerHTML = `
            <video controls autoplay>
                <source src="${media.url}" type="video/mp4">
                Your browser does not support the video tag.
            </video>
        `;
    } else {
        modalContent.innerHTML = `<img src="${media.url}" alt="Issue media">`;
    }
    
    counter.textContent = `${currentMediaIndex + 1} / ${window.currentIssueImages.length}`;
}

// Close modal on escape key
document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape') {
        closeMediaModal();
    } else if (e.key === 'ArrowLeft') {
        changeMedia(-1);
    } else if (e.key === 'ArrowRight') {
        changeMedia(1);
    }
});

// Close modal when clicking outside the image
document.getElementById('mediaModal')?.addEventListener('click', function(e) {
    if (e.target === this) {
        closeMediaModal();
    }
});

// Initialize on page load
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initIssuePage);
} else {
    initIssuePage();
}

// Real-time integration - join issue room when issue page loads
setTimeout(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const issueId = urlParams.get('id');
    
    if (typeof realtimeManager !== 'undefined' && issueId) {
        realtimeManager.joinIssue(issueId);
    }
}, 1000);

// Function to add comment to UI (called by realtime manager)
function addCommentToUI(comment) {
    const commentsList = document.getElementById('commentsList');
    if (!commentsList) return;
    
    // Create comment element
    const commentDiv = document.createElement('div');
    commentDiv.className = 'comment';
    commentDiv.innerHTML = `
        <img src="${comment.authorId.avatar || '/images/default-avatar.png'}" alt="${comment.authorId.name}">
        <div class="comment-content">
            <div class="comment-header">
                <strong>${comment.authorId.name}</strong>
                <span class="comment-time">Just now</span>
            </div>
            <p>${comment.body}</p>
        </div>
    `;
    
    commentsList.appendChild(commentDiv);
}

// Function to add update to timeline (called by realtime manager)
function addUpdateToTimeline(update) {
    const timeline = document.querySelector('.timeline');
    if (!timeline) return;
    
    // Create timeline item
    const timelineItem = document.createElement('div');
    timelineItem.className = 'timeline-item';
    timelineItem.innerHTML = `
        <div class="timeline-dot"></div>
        <div class="timeline-content">
            <div class="timeline-header">
                <strong>Authority Update</strong>
                <span class="timeline-time">Just now</span>
            </div>
            <p>${update.content}</p>
            ${update.mediaUrl ? `<img src="${update.mediaUrl}" alt="Update media" style="max-width: 100%; margin-top: 10px; border-radius: 8px;">` : ''}
        </div>
    `;
    
    // Insert at the top of timeline
    timeline.insertBefore(timelineItem, timeline.firstChild);
}

