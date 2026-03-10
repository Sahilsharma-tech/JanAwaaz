// Admin dashboard logic
// API_URL is defined in auth.js
let currentUser = null;
let currentUsersPage = 1;
let currentIssuesPage = 1;
let currentAuthoritiesPage = 1;
let currentModerationPage = 1;

// Initialize admin dashboard
async function initAdmin() {
    currentUser = await checkAuth();
    
    if (!currentUser) {
        window.location.href = '/login';
        return;
    }
    
    // Check if user is admin
    if (currentUser.role !== 'admin') {
        alert('Access denied. Admin privileges required.');
        window.location.href = '/district';
        return;
    }
    
    await loadStats();
    await loadUsers();
    setupEventListeners();
}

// Load dashboard statistics
async function loadStats() {
    try {
        const response = await fetch(`${API_URL}/admin/stats`, {
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to load stats');
        
        const data = await response.json();
        displayStats(data.stats);
    } catch (error) {
        console.error('Error loading stats:', error);
    }
}

// Display statistics
function displayStats(stats) {
    document.getElementById('totalUsers').textContent = stats.totalUsers;
    document.getElementById('totalIssues').textContent = stats.totalIssues;
    document.getElementById('pendingIssues').textContent = stats.pendingIssues;
    document.getElementById('resolvedIssues').textContent = stats.resolvedIssues;
    document.getElementById('bannedUsers').textContent = stats.bannedUsers;
    document.getElementById('unverifiedAuthorities').textContent = stats.unverifiedAuthorities;
    // Populate right sidebar stats
    const sidebarFields = {
        sidebarTotalUsers: stats.totalUsers,
        sidebarTotalIssues: stats.totalIssues,
        sidebarPending: stats.pendingIssues,
        sidebarResolved: stats.resolvedIssues
    };
    for (const [id, val] of Object.entries(sidebarFields)) {
        const el = document.getElementById(id);
        if (el) el.textContent = val;
    }
}

// Load users
async function loadUsers(page = 1) {
    try {
        const role = document.getElementById('userRoleFilter')?.value || '';
        const banned = document.getElementById('userBannedFilter')?.value || '';
        
        const params = new URLSearchParams();
        if (role) params.append('role', role);
        if (banned) params.append('banned', banned);
        params.append('page', page);
        params.append('limit', 20);
        
        const response = await fetch(`${API_URL}/admin/users?${params}`, {
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to load users');
        
        const data = await response.json();
        displayUsers(data.users);
        displayPagination('users', data.pagination);
        currentUsersPage = page;
    } catch (error) {
        console.error('Error loading users:', error);
        document.getElementById('usersTableBody').innerHTML = 
            '<tr><td colspan="7" class="error-message">Failed to load users</td></tr>';
    }
}

// Display users
function displayUsers(users) {
    const tbody = document.getElementById('usersTableBody');
    
    if (!users || users.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7">No users found</td></tr>';
        return;
    }
    
    tbody.innerHTML = users.map(user => `
        <tr>
            <td><strong>${user.username}</strong></td>
            <td>${user.email}</td>
            <td><span class="badge badge-${user.role}">${user.role}</span></td>
            <td>${user.district || 'N/A'}</td>
            <td>${user.isBanned ? '<span class="badge badge-danger">Banned</span>' : '<span class="badge badge-success">Active</span>'}</td>
            <td>${user.isVerified ? '<span class="badge badge-primary">✓ Verified</span>' : '<span class="badge badge-secondary">Unverified</span>'}</td>
            <td class="actions">
                ${user.role !== 'admin' ? `
                    ${!user.isBanned ? 
                        `<button class="btn-action btn-danger" onclick="banUser('${user._id}')">Ban</button>` :
                        `<button class="btn-action btn-success" onclick="unbanUser('${user._id}')">Unban</button>`
                    }
                ` : '<span class="text-muted">Protected</span>'}
                ${user.role === 'authority' && !user.isVerified ? 
                    `<button class="btn-action btn-primary" onclick="verifyUser('${user._id}')">Verify</button>` : ''}
            </td>
        </tr>
    `).join('');
}

// Load issues
async function loadIssues(page = 1) {
    try {
        const status = document.getElementById('issueStatusFilter')?.value || '';
        const featured = document.getElementById('issueFeaturedFilter')?.value || '';
        
        const params = new URLSearchParams();
        if (status) params.append('status', status);
        if (featured) params.append('featured', featured);
        params.append('page', page);
        params.append('limit', 20);
        
        const response = await fetch(`${API_URL}/admin/issues?${params}`, {
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to load issues');
        
        const data = await response.json();
        displayIssues(data.issues);
        displayPagination('issues', data.pagination);
        currentIssuesPage = page;
    } catch (error) {
        console.error('Error loading issues:', error);
        document.getElementById('issuesTableBody').innerHTML = 
            '<tr><td colspan="7" class="error-message">Failed to load issues</td></tr>';
    }
}

// Display issues
function displayIssues(issues) {
    const tbody = document.getElementById('issuesTableBody');
    
    if (!issues || issues.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7">No issues found</td></tr>';
        return;
    }
    
    tbody.innerHTML = issues.map(issue => `
        <tr>
            <td>
                <a href="/issue/${issue._id}" target="_blank">${issue.title}</a>
            </td>
            <td><span class="badge">${issue.category}</span></td>
            <td>${issue.reportedBy?.username || 'N/A'}</td>
            <td><span class="status-badge status-${issue.status}">${formatStatus(issue.status)}</span></td>
            <td>${issue.upvoteCount}</td>
            <td>${issue.isFeatured ? '<span class="badge badge-warning">⭐ Featured</span>' : ''}</td>
            <td class="actions">
                ${!issue.isFeatured ?
                    `<button class="btn-action btn-warning" onclick="featureIssue('${issue._id}')">Feature</button>` :
                    `<button class="btn-action btn-secondary" onclick="unfeatureIssue('${issue._id}')">Unfeature</button>`
                }
                <button class="btn-action btn-danger" onclick="deleteIssue('${issue._id}')">Delete</button>
            </td>
        </tr>
    `).join('');
}

// Load authorities
async function loadAuthorities(page = 1) {
    try {
        const verified = document.getElementById('authorityVerifiedFilter')?.value || '';
        
        const params = new URLSearchParams();
        params.append('role', 'authority');
        if (verified) params.append('verified', verified);
        params.append('page', page);
        params.append('limit', 20);
        
        const response = await fetch(`${API_URL}/admin/users?${params}`, {
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to load authorities');
        
        const data = await response.json();
        displayAuthorities(data.users);
        displayPagination('authorities', data.pagination);
        currentAuthoritiesPage = page;
    } catch (error) {
        console.error('Error loading authorities:', error);
        document.getElementById('authoritiesTableBody').innerHTML = 
            '<tr><td colspan="7" class="error-message">Failed to load authorities</td></tr>';
    }
}

// Display authorities
function displayAuthorities(authorities) {
    const tbody = document.getElementById('authoritiesTableBody');
    
    if (!authorities || authorities.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7">No authorities found</td></tr>';
        return;
    }
    
    tbody.innerHTML = authorities.map(auth => `
        <tr>
            <td><strong>${auth.username}</strong></td>
            <td>${auth.email}</td>
            <td>${auth.district || 'N/A'}</td>
            <td>${auth.state || 'N/A'}</td>
            <td>${auth.isVerified ? '<span class="badge badge-success">✓ Verified</span>' : '<span class="badge badge-warning">⚠ Unverified</span>'}</td>
            <td>${auth.isBanned ? '<span class="badge badge-danger">Banned</span>' : '<span class="badge badge-success">Active</span>'}</td>
            <td class="actions">
                ${!auth.isVerified ?
                    `<button class="btn-action btn-primary" onclick="verifyUser('${auth._id}')">Verify</button>` :
                    `<button class="btn-action btn-secondary" onclick="unverifyUser('${auth._id}')">Unverify</button>`
                }
                ${!auth.isBanned ?
                    `<button class="btn-action btn-danger" onclick="banUser('${auth._id}')">Ban</button>` :
                    `<button class="btn-action btn-success" onclick="unbanUser('${auth._id}')">Unban</button>`
                }
            </td>
        </tr>
    `).join('');
}

// Load moderation (flagged issues)
async function loadModeration(page = 1) {
    try {
        const params = new URLSearchParams();
        params.append('page', page);
        params.append('limit', 20);
        
        const response = await fetch(`${API_URL}/admin/moderation?${params}`, {
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to load flagged issues');
        
        const data = await response.json();
        displayModeration(data.flaggedIssues);
        displayPagination('moderation', data.pagination);
        currentModerationPage = page;
    } catch (error) {
        console.error('Error loading flagged issues:', error);
        document.getElementById('moderationTableBody').innerHTML = 
            '<tr><td colspan="7" class="error-message">Failed to load flagged issues</td></tr>';
    }
}

// Display moderation (flagged issues)
function displayModeration(issues) {
    const tbody = document.getElementById('moderationTableBody');
    
    if (!issues || issues.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7">No flagged issues found</td></tr>';
        return;
    }
    
    tbody.innerHTML = issues.map(issue => `
        <tr>
            <td><strong>${issue.title}</strong></td>
            <td>${issue.reportedBy?.username || 'Unknown'}</td>
            <td>${issue.flagReason || 'No reason provided'}</td>
            <td>${issue.district || 'N/A'}</td>
            <td><span class="badge badge-${getStatusColor(issue.status)}">${capitalize(issue.status)}</span></td>
            <td>${new Date(issue.createdAt).toLocaleDateString()}</td>
            <td class="actions">
                <button class="btn-action btn-primary" onclick="viewIssue('${issue._id}')">View</button>
                <button class="btn-action btn-danger" onclick="deleteIssueFromModeration('${issue._id}')">Delete</button>
                <button class="btn-action btn-secondary" onclick="banIssueReporter('${issue.reportedBy?._id}')">Ban User</button>
            </td>
        </tr>
    `).join('');
}

// Display pagination
function displayPagination(type, pagination) {
    const container = document.getElementById(`${type}Pagination`);
    
    if (pagination.pages <= 1) {
        container.innerHTML = '';
        return;
    }
    
    let html = '<div class="pagination-controls">';
    
    if (pagination.page > 1) {
        html += `<button class="btn-pagination" onclick="load${capitalize(type)}(${pagination.page - 1})">Previous</button>`;
    }
    
    html += `<span class="pagination-info">Page ${pagination.page} of ${pagination.pages}</span>`;
    
    if (pagination.page < pagination.pages) {
        html += `<button class="btn-pagination" onclick="load${capitalize(type)}(${pagination.page + 1})">Next</button>`;
    }
    
    html += '</div>';
    container.innerHTML = html;
}

// Ban user
async function banUser(userId) {
    if (!confirm('Are you sure you want to ban this user?')) return;
    
    try {
        const response = await fetch(`${API_URL}/admin/users/${userId}/ban`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) {
            const data = await response.json();
            throw new Error(data.error || 'Failed to ban user');
        }
        
        alert('User banned successfully');
        await loadStats();
        await reloadCurrentTab();
    } catch (error) {
        console.error('Error banning user:', error);
        alert(error.message);
    }
}

// Unban user
async function unbanUser(userId) {
    try {
        const response = await fetch(`${API_URL}/admin/users/${userId}/unban`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to unban user');
        
        alert('User unbanned successfully');
        await loadStats();
        await reloadCurrentTab();
    } catch (error) {
        console.error('Error unbanning user:', error);
        alert('Failed to unban user');
    }
}

// Verify user
async function verifyUser(userId) {
    try {
        const response = await fetch(`${API_URL}/admin/users/${userId}/verify`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to verify user');
        
        alert('Authority verified successfully');
        await loadStats();
        await reloadCurrentTab();
    } catch (error) {
        console.error('Error verifying user:', error);
        alert('Failed to verify authority');
    }
}

// Unverify user
async function unverifyUser(userId) {
    if (!confirm('Remove verification from this authority?')) return;
    
    try {
        const response = await fetch(`${API_URL}/admin/users/${userId}/unverify`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to unverify user');
        
        alert('Authority verification removed');
        await reloadCurrentTab();
    } catch (error) {
        console.error('Error unverifying user:', error);
        alert('Failed to remove verification');
    }
}

// Delete issue
async function deleteIssue(issueId) {
    if (!confirm('Are you sure you want to delete this issue? This action cannot be undone.')) return;
    
    try {
        const response = await fetch(`${API_URL}/admin/issues/${issueId}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to delete issue');
        
        alert('Issue deleted successfully');
        await loadStats();
        await loadIssues(currentIssuesPage);
    } catch (error) {
        console.error('Error deleting issue:', error);
        alert('Failed to delete issue');
    }
}

// Feature issue
async function featureIssue(issueId) {
    try {
        const response = await fetch(`${API_URL}/admin/issues/${issueId}/feature`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to feature issue');
        
        alert('Issue featured successfully');
        await loadStats();
        await loadIssues(currentIssuesPage);
    } catch (error) {
        console.error('Error featuring issue:', error);
        alert('Failed to feature issue');
    }
}

// Unfeature issue
async function unfeatureIssue(issueId) {
    try {
        const response = await fetch(`${API_URL}/admin/issues/${issueId}/unfeature`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to unfeature issue');
        
        alert('Issue unfeatured successfully');
        await loadIssues(currentIssuesPage);
    } catch (error) {
        console.error('Error unfeaturing issue:', error);
        alert('Failed to unfeature issue');
    }
}

// Setup event listeners
function setupEventListeners() {
    // Tab switching
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            const tab = e.target.dataset.tab;
            switchTab(tab);
        });
    });
    
    // Filters
    document.getElementById('userRoleFilter')?.addEventListener('change', () => {
        currentUsersPage = 1;
        loadUsers(1);
    });
    
    document.getElementById('userBannedFilter')?.addEventListener('change', () => {
        currentUsersPage = 1;
        loadUsers(1);
    });
    
    document.getElementById('issueStatusFilter')?.addEventListener('change', () => {
        currentIssuesPage = 1;
        loadIssues(1);
    });
    
    document.getElementById('issueFeaturedFilter')?.addEventListener('change', () => {
        currentIssuesPage = 1;
        loadIssues(1);
    });
    
    document.getElementById('authorityVerifiedFilter')?.addEventListener('change', () => {
        currentAuthoritiesPage = 1;
        loadAuthorities(1);
    });
}

// Switch tab
function switchTab(tabName) {
    // Update tab buttons
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    
    // Update tab content
    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.remove('active');
    });
    
    const activeTab = document.getElementById(`${tabName}Tab`);
    if (activeTab) {
        activeTab.classList.add('active');
    }
    
    // Load data for the tab
    if (tabName === 'users') {
        loadUsers(currentUsersPage);
    } else if (tabName === 'issues') {
        loadIssues(currentIssuesPage);
    } else if (tabName === 'authorities') {
        loadAuthorities(currentAuthoritiesPage);
    } else if (tabName === 'moderation') {
        loadModeration(currentModerationPage);
    }
}

// Reload current tab
async function reloadCurrentTab() {
    const activeTab = document.querySelector('.tab-btn.active');
    if (activeTab) {
        const tab = activeTab.dataset.tab;
        if (tab === 'users') {
            await loadUsers(currentUsersPage);
        } else if (tab === 'issues') {
            await loadIssues(currentIssuesPage);
        } else if (tab === 'authorities') {
            await loadAuthorities(currentAuthoritiesPage);
        } else if (tab === 'moderation') {
            await loadModeration(currentModerationPage);
        }
    }
}

// Utility functions
function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function formatStatus(status) {
    const statusMap = {
        'pending': 'Pending',
        'accepted': 'Accepted',
        'in_progress': 'In Progress',
        'resolved': 'Resolved',
        'denied': 'Denied'
    };
    return statusMap[status] || status;
}

function getStatusColor(status) {
    const colorMap = {
        'pending': 'warning',
        'accepted': 'info',
        'in_progress': 'primary',
        'resolved': 'success',
        'denied': 'danger'
    };
    return colorMap[status] || 'secondary';
}

// Moderation helper functions
function viewIssue(issueId) {
    window.open(`/issue.html?id=${issueId}`, '_blank');
}

async function deleteIssueFromModeration(issueId) {
    if (!confirm('Are you sure you want to delete this issue? This action cannot be undone.')) {
        return;
    }
    
    try {
        const response = await fetch(`${API_URL}/admin/issues/${issueId}`, {
            method: 'DELETE',
            headers: {
                'Authorization': `Bearer ${getToken()}`
            }
        });
        
        if (!response.ok) throw new Error('Failed to delete issue');
        
        alert('Issue deleted successfully');
        await loadModeration(currentModerationPage);
        await loadStats();
    } catch (error) {
        console.error('Error deleting issue:', error);
        alert('Failed to delete issue');
    }
}

async function banIssueReporter(userId) {
    if (!userId) {
        alert('User ID not found');
        return;
    }
    
    if (!confirm('Are you sure you want to ban this user?')) {
        return;
    }
    
    try {
        const response = await fetch(`${API_URL}/admin/ban-user`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${getToken()}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ userId: userId })
        });
        
        if (!response.ok) throw new Error('Failed to ban user');
        
        alert('User banned successfully');
        await loadModeration(currentModerationPage);
        await loadStats();
    } catch (error) {
        console.error('Error banning user:', error);
        alert('Failed to ban user');
    }
}

// Initialize on page load
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAdmin);
} else {
    initAdmin();
}
