// India Feed page logic
// API_URL is defined in auth.js
let currentUser = null;
let allIssues = [];
let currentFilter = 'hot';
let currentPage = 1;
let isLoading = false;
let hasMore = true;
const PAGE_SIZE = 20;

// Filter descriptions
const filterDescriptions = {
    hot: 'Showing hottest issues based on upvotes and recency',
    trending: 'Showing issues with fastest upvote growth in the last 24 hours',
    new: 'Showing most recently reported issues',
    top: 'Showing all-time most upvoted issues'
};

// Initialize India feed page
async function initIndiaFeed() {
    currentUser = await checkAuth();
    // Allow viewing without authentication, but disable actions
    
    // Update navigation
    await updateNavigation();
    
    loadIssues();
    loadStats();
    setupEventListeners();
}

// Load India-wide statistics
async function loadStats() {
    try {
        const res = await fetch(`${API_URL}/stats/overview`);
        if (!res.ok) return;
        const data = await res.json();
        const s = data.overview;
        
        // Update stats in sidebar
        if (s.totalIssues !== undefined) {
            document.getElementById('statNational').textContent = s.totalIssues.toLocaleString();
        }
        if (s.resolvedIssues !== undefined) {
            document.getElementById('statMonthly').textContent = s.resolvedIssues.toLocaleString();
        }
    } catch (e) {
        console.error('Error loading stats:', e);
    }
}

// Load issues from API
async function loadIssues(append = false) {
    if (isLoading) return;
    isLoading = true;

    const params = new URLSearchParams();
    params.append('filter', currentFilter);
    params.append('page', currentPage);
    params.append('limit', PAGE_SIZE);

    // Show loading indicator
    if (!append) {
        document.getElementById('issuesFeed').innerHTML = '<div class="loading">Loading issues...</div>';
    } else {
        showLoadingIndicator();
    }

    try {
        // Include auth header only if user is logged in
        const headers = {};
        if (getToken()) {
            headers['Authorization'] = `Bearer ${getToken()}`;
        }
        
        const response = await fetch(`${API_URL}/issues/feed/india?${params}`, {
            headers: headers
        });

        if (!response.ok) throw new Error('Failed to load issues');

        const data = await response.json();
        
        if (append) {
            allIssues = [...allIssues, ...data.issues];
        } else {
            allIssues = data.issues;
        }
        
        hasMore = data.pagination.hasMore;
        displayIssues(allIssues);
        hideLoadingIndicator();
    } catch (error) {
        console.error('Error loading issues:', error);
        document.getElementById('issuesFeed').innerHTML = 
            '<p class="error-message show">Failed to load issues. Please try again.</p>';
    } finally {
        isLoading = false;
    }
}

// Display issues in feed
function displayIssues(issues) {
    const feed = document.getElementById('issuesFeed');

    if (issues.length === 0) {
        feed.innerHTML = '<p class="no-issues">No issues found in this category yet.</p>';
        return;
    }

    feed.innerHTML = issues.map(issue => {
        const authorName = issue.reportedBy?.displayName || issue.reportedBy?.name || 'Anonymous';
        const authorUsername = issue.reportedBy?.username || '';
        const avatarLetter = authorName.charAt(0).toUpperCase();
        const isVerifiedAuthor = issue.reportedBy?.isAadhaarVerified || issue.reportedBy?.isVerified;
        return `
        <div class="issue-card" onclick="window.location='/issue/${issue._id}'">
            <div class="issue-card-top">
                <div class="issue-avatar" onclick="event.stopPropagation(); ${authorUsername ? `window.location='/profile/${authorUsername}'` : 'return false;'}">${avatarLetter}</div>
                <div class="issue-card-body">
                    <div class="issue-card-author-row">
                        <span class="issue-author-name">${authorUsername ? `<a href="/profile/${authorUsername}" onclick="event.stopPropagation()">${authorName}</a>` : authorName}</span>
                        ${isVerifiedAuthor ? '<span class="verified-badge">✓</span>' : ''}
                        ${authorUsername ? `<span class="issue-author-handle"><a href="/profile/${authorUsername}" onclick="event.stopPropagation()">@${authorUsername}</a></span>` : ''}
                        <span class="issue-time-dot">·</span>
                        <span class="issue-time-dot">${getTimeAgo(issue.createdAt)}</span>
                    </div>
                    <span class="issue-category-badge">${getCategoryIcon(issue.category)} ${issue.category}</span>
                    ${issue.severityScore ? `<span class="severity-badge" style="margin-left:6px;" title="Severity">⚡ ${issue.severityScore.toFixed(1)}</span>` : ''}
                    <div class="issue-card-title"><a href="/issue/${issue._id}" onclick="event.stopPropagation()">${issue.title}</a></div>
                    <p class="issue-description">${issue.description.substring(0, 160)}${issue.description.length > 160 ? '...' : ''}</p>
                    <div class="issue-card-meta">
                        <span>📍 ${issue.district}${issue.state ? ', ' + issue.state : ''}</span>
                        <span class="status-badge status-${issue.status}">${formatStatus(issue.status)}</span>
                    </div>
                    <div class="issue-card-actions" onclick="event.stopPropagation()">
                        <button class="issue-action-btn">💬 Comment</button>
                        <button class="issue-action-btn">👍 ${issue.upvoteCount} ${issue.upvoteCount === 1 ? 'upvote' : 'upvotes'}</button>
                        <button class="issue-action-btn">🔗 Share</button>
                    </div>
                </div>
            </div>
        </div>`;
    }).join('');
    
    feed.innerHTML += '<div id="loadingIndicator" style="display: none;"></div>';
    
    // Show end message if no more issues
    if (!hasMore && allIssues.length > 0) {
        feed.innerHTML += '<div class="end-of-feed">You\'ve reached the end of the feed</div>';
    }
}

// Setup event listeners
function setupEventListeners() {
    // Tab buttons
    const tabButtons = document.querySelectorAll('.feed-tab-btn, .tab-btn');
    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            // Remove active class from all tabs
            tabButtons.forEach(b => b.classList.remove('active'));
            
            // Add active class to clicked tab
            btn.classList.add('active');
            
            // Update filter
            const newFilter = btn.dataset.filter;
            if (newFilter !== currentFilter) {
                currentFilter = newFilter;
                currentPage = 1;
                hasMore = true;
                
                // Update description
                document.getElementById('feedDescription').textContent = filterDescriptions[currentFilter];
                
                // Load issues with new filter
                loadIssues(false);
            }
        });
    });

    // Infinite scroll
    window.addEventListener('scroll', handleInfiniteScroll);
}

// Handle infinite scroll
function handleInfiniteScroll() {
    if (isLoading || !hasMore) return;

    const scrollPosition = window.innerHeight + window.scrollY;
    const threshold = document.documentElement.scrollHeight - 500;

    if (scrollPosition >= threshold) {
        currentPage++;
        loadIssues(true);
    }
}

// Show loading indicator
function showLoadingIndicator() {
    const indicator = document.getElementById('loadingIndicator');
    if (indicator) {
        indicator.style.display = 'block';
        indicator.innerHTML = '<div class="loading">Loading more issues...</div>';
    }
}

// Hide loading indicator
function hideLoadingIndicator() {
    const indicator = document.getElementById('loadingIndicator');
    if (indicator) {
        indicator.style.display = 'none';
    }
}

// Get category icon
function getCategoryIcon(category) {
    const icons = {
        roads: '🛣️',
        garbage: '🗑️',
        electricity: '⚡',
        water: '💧',
        streetlight: '💡',
        drainage: '🌊',
        other: '📋'
    };
    return icons[category] || '📋';
}

// Format status
function formatStatus(status) {
    const statusMap = {
        pending: 'Pending',
        accepted: 'Accepted',
        in_progress: 'In Progress',
        resolved: 'Resolved',
        denied: 'Denied'
    };
    return statusMap[status] || status;
}

// Get time ago
function getTimeAgo(date) {
    const seconds = Math.floor((new Date() - new Date(date)) / 1000);
    
    const intervals = {
        year: 31536000,
        month: 2592000,
        week: 604800,
        day: 86400,
        hour: 3600,
        minute: 60
    };
    
    for (const [unit, secondsInUnit] of Object.entries(intervals)) {
        const interval = Math.floor(seconds / secondsInUnit);
        if (interval >= 1) {
            return `${interval} ${unit}${interval > 1 ? 's' : ''} ago`;
        }
    }
    
    return 'just now';
}

// Initialize on page load
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initIndiaFeed);
} else {
    initIndiaFeed();
}
