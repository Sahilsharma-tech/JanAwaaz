// Notifications functionality
// API_URL is defined in auth.js

let notificationsOpen = false;
let unreadCount = 0;

// Initialize notifications
function initNotifications() {
    createNotificationUI();
    loadNotifications();
    
    // Poll for new notifications every 30 seconds
    setInterval(loadUnreadCount, 30000);
}

// Create notification UI elements
function createNotificationUI() {
    const navLinks = document.querySelector('.nav-links');
    if (!navLinks) return;

    const notificationBtn = document.createElement('a');
    notificationBtn.href = '#';
    notificationBtn.id = 'notificationBtn';
    notificationBtn.className = 'notification-btn';
    notificationBtn.innerHTML = `
        <span class="notification-icon">🔔</span>
        <span class="notification-badge" id="notificationBadge" style="display: none;">0</span>
    `;
    notificationBtn.addEventListener('click', toggleNotifications);

    // Insert before logout button
    const logoutLink = document.getElementById('navLogout');
    if (logoutLink) {
        navLinks.insertBefore(notificationBtn, logoutLink);
    }

    // Create notification dropdown
    const dropdown = document.createElement('div');
    dropdown.id = 'notificationDropdown';
    dropdown.className = 'notification-dropdown';
    dropdown.style.display = 'none';
    dropdown.innerHTML = `
        <div class="notification-header">
            <h3>Notifications</h3>
            <button id="markAllReadBtn" class="btn-link">Mark all as read</button>
        </div>
        <div class="notification-list" id="notificationList">
            <div class="loading">Loading notifications...</div>
        </div>
    `;
    document.body.appendChild(dropdown);

    document.getElementById('markAllReadBtn').addEventListener('click', markAllAsRead);

    // Close dropdown when clicking outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.notification-btn') && !e.target.closest('.notification-dropdown')) {
            closeNotifications();
        }
    });
}

// Toggle notification dropdown
function toggleNotifications(e) {
    e.preventDefault();
    const dropdown = document.getElementById('notificationDropdown');
    
    if (notificationsOpen) {
        closeNotifications();
    } else {
        openNotifications();
    }
}

// Open notifications
function openNotifications() {
    const dropdown = document.getElementById('notificationDropdown');
    const btn = document.getElementById('notificationBtn');
    
    dropdown.style.display = 'block';
    notificationsOpen = true;
    
    // Position dropdown below button
    const rect = btn.getBoundingClientRect();
    dropdown.style.top = (rect.bottom + 5) + 'px';
    dropdown.style.right = (window.innerWidth - rect.right) + 'px';
    
    loadNotifications();
}

// Close notifications
function closeNotifications() {
    const dropdown = document.getElementById('notificationDropdown');
    dropdown.style.display = 'none';
    notificationsOpen = false;
}

// Load notifications
async function loadNotifications() {
    const token = getToken();
    if (!token) return;

    try {
        const response = await fetch(`${API_URL}/notifications?limit=20`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) throw new Error('Failed to load notifications');

        const { notifications, unreadCount: count } = await response.json();
        
        unreadCount = count;
        updateBadge();
        displayNotifications(notifications);
    } catch (error) {
        console.error('Error loading notifications:', error);
    }
}

// Load unread count only
async function loadUnreadCount() {
    const token = getToken();
    if (!token) return;

    try {
        const response = await fetch(`${API_URL}/notifications/unread/count`, {
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (!response.ok) return;

        const { count } = await response.json();
        unreadCount = count;
        updateBadge();
    } catch (error) {
        console.error('Error loading unread count:', error);
    }
}

// Update notification badge
function updateBadge() {
    const badge = document.getElementById('notificationBadge');
    if (!badge) return;

    if (unreadCount > 0) {
        badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
        badge.style.display = 'inline-block';
    } else {
        badge.style.display = 'none';
    }
}

// Display notifications
function displayNotifications(notifications) {
    const list = document.getElementById('notificationList');
    
    // If notification list doesn't exist on this page, skip
    if (!list) return;
    
    if (notifications.length === 0) {
        list.innerHTML = '<div class="no-notifications">No notifications yet</div>';
        return;
    }

    list.innerHTML = notifications.map(notif => `
        <div class="notification-item ${notif.isRead ? '' : 'unread'}" data-id="${notif._id}">
            <div class="notification-icon">${getNotificationIcon(notif.type)}</div>
            <div class="notification-content">
                <div class="notification-title">${notif.title}</div>
                <div class="notification-message">${notif.message}</div>
                <div class="notification-time">${getTimeAgo(notif.createdAt)}</div>
            </div>
            ${!notif.isRead ? '<span class="unread-dot"></span>' : ''}
        </div>
    `).join('');

    // Add click handlers
    list.querySelectorAll('.notification-item').forEach(item => {
        item.addEventListener('click', () => handleNotificationClick(item.dataset.id, notifications));
    });
}

// Get notification icon
function getNotificationIcon(type) {
    const icons = {
        'issue_accepted': '✅',
        'issue_update': '🔄',
        'comment_reply': '💬'
    };
    return icons[type] || '🔔';
}

// Handle notification click
async function handleNotificationClick(notificationId, notifications) {
    const notification = notifications.find(n => n._id === notificationId);
    if (!notification) return;

    // Mark as read
    if (!notification.isRead) {
        await markAsRead(notificationId);
    }

    // Navigate to related page
    if (notification.metadata.issueId) {
        window.location.href = `/issue/${notification.metadata.issueId}`;
    }
}

// Mark notification as read
async function markAsRead(notificationId) {
    const token = getToken();
    if (!token) return;

    try {
        const response = await fetch(`${API_URL}/notifications/${notificationId}/read`, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (response.ok) {
            unreadCount = Math.max(0, unreadCount - 1);
            updateBadge();
            loadNotifications();
        }
    } catch (error) {
        console.error('Error marking notification as read:', error);
    }
}

// Mark all as read
async function markAllAsRead() {
    const token = getToken();
    if (!token) return;

    try {
        const response = await fetch(`${API_URL}/notifications/mark-all-read`, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${token}`
            }
        });

        if (response.ok) {
            unreadCount = 0;
            updateBadge();
            loadNotifications();
        }
    } catch (error) {
        console.error('Error marking all as read:', error);
    }
}

// Helper function to get time ago
function getTimeAgo(dateString) {
    const date = new Date(dateString);
    const now = new Date();
    const seconds = Math.floor((now - date) / 1000);

    if (seconds < 60) return 'just now';
    if (seconds < 3600) return `${Math.floor(seconds / 60)} minutes ago`;
    if (seconds < 86400) return `${Math.floor(seconds / 3600)} hours ago`;
    if (seconds < 604800) return `${Math.floor(seconds / 86400)} days ago`;
    
    return date.toLocaleDateString();
}

// Helper to get auth token
function getToken() {
    try {
        return localStorage.getItem('token');
    } catch (e) {
        console.warn('localStorage access denied:', e);
        return null;
    }
}

// Initialize when DOM is ready
if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            if (getToken()) {
                initNotifications();
            }
        });
    } else {
        if (getToken()) {
            initNotifications();
        }
    }
}

// Function to update notification badge (called by realtime manager)
function updateNotificationBadge() {
    loadUnreadCount();
}

