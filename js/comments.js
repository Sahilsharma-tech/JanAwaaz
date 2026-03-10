// Comments functionality
// API_URL is defined in auth.js

// This file provides reusable comment functions
// The main comment logic is in issue.js since comments are part of the issue page

async function loadComments(issueId) {
    try {
        const response = await fetch(`${API_URL}/comments/issue/${issueId}`);
        
        if (!response.ok) throw new Error('Failed to load comments');
        
        const data = await response.json();
        return data.comments;
    } catch (error) {
        console.error('Load comments error:', error);
        return [];
    }
}

async function addComment(issueId, content, token) {
    try {
        const response = await fetch(`${API_URL}/comments`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({
                content,
                issueId
            })
        });

        if (!response.ok) throw new Error('Failed to add comment');
        
        const data = await response.json();
        return data.comment;
    } catch (error) {
        console.error('Add comment error:', error);
        throw error;
    }
}

async function deleteComment(commentId, token) {
    try {
        const response = await fetch(`${API_URL}/comments/${commentId}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) throw new Error('Failed to delete comment');
        
        return true;
    } catch (error) {
        console.error('Delete comment error:', error);
        throw error;
    }
}

function renderComments(comments, container) {
    if (!comments || comments.length === 0) {
        container.innerHTML = '<p class="no-issues">No comments yet.</p>';
        return;
    }

    container.innerHTML = comments.map(comment => `
        <div class="comment ${comment.isOfficial ? 'comment-official' : ''}">
            <div class="comment-header">
                <span class="comment-author">
                    ${comment.author.name}
                    ${comment.author.role === 'authority' || comment.author.role === 'admin' ? 
                        `<span class="badge">${comment.author.role}</span>` : ''}
                </span>
                <span class="comment-date">${formatCommentDate(comment.createdAt)}</span>
            </div>
            <p>${comment.content}</p>
        </div>
    `).join('');
}

function formatCommentDate(dateString) {
    const date = new Date(dateString);
    const now = new Date();
    const diffTime = Math.abs(now - date);
    const diffMinutes = Math.floor(diffTime / (1000 * 60));
    const diffHours = Math.floor(diffTime / (1000 * 60 * 60));
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (diffMinutes < 1) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes} minute${diffMinutes > 1 ? 's' : ''} ago`;
    if (diffHours < 24) return `${diffHours} hour${diffHours > 1 ? 's' : ''} ago`;
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return `${diffDays} days ago`;
    
    return date.toLocaleDateString();
}
