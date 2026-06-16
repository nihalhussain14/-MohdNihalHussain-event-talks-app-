// State Management
let state = {
    feedTitle: 'BigQuery - Release notes',
    lastFetched: 0,
    source: 'cache',
    updates: [], // Flattened list of individual parsed update items
    filters: {
        category: 'all',
        query: ''
    },
    selectedUpdate: null
};

// DOM Elements
const syncStatusEl = document.getElementById('sync-status');
const searchInput = document.getElementById('search-input');
const clearSearchBtn = document.getElementById('clear-search');
const refreshBtn = document.getElementById('refresh-btn');
const refreshIcon = document.getElementById('refresh-icon');
const filterPills = document.querySelectorAll('.filter-pill');
const releaseFeedEl = document.getElementById('release-feed');
const skeletonsEl = document.getElementById('feed-skeletons');
const errorContainer = document.getElementById('error-container');
const errorMessageEl = document.getElementById('error-message');
const retryBtn = document.getElementById('retry-btn');
const emptyContainer = document.getElementById('empty-container');
const resetFiltersBtn = document.getElementById('reset-filters-btn');

// Modal Elements
const tweetModal = document.getElementById('tweet-modal');
const closeModalBtn = document.getElementById('close-modal-btn');
const tweetTextarea = document.getElementById('tweet-textarea');
const tweetPreviewText = document.getElementById('tweet-preview-text');
const charCountEl = document.getElementById('char-count');
const charWarningEl = document.getElementById('char-warning');
const copyTweetBtn = document.getElementById('copy-tweet-btn');
const publishTweetBtn = document.getElementById('publish-tweet-btn');

// Initialize Application
document.addEventListener('DOMContentLoaded', () => {
    fetchReleaseNotes();
    setupEventListeners();
});

// Setup Events
function setupEventListeners() {
    // Refresh button
    refreshBtn.addEventListener('click', () => fetchReleaseNotes(true));
    
    // Search input
    searchInput.addEventListener('input', (e) => {
        state.filters.query = e.target.value.trim();
        clearSearchBtn.style.display = state.filters.query ? 'flex' : 'none';
        renderFeed();
    });
    
    clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        state.filters.query = '';
        clearSearchBtn.style.display = 'none';
        searchInput.focus();
        renderFeed();
    });
    
    // Filter pills
    filterPills.forEach(pill => {
        pill.addEventListener('click', (e) => {
            filterPills.forEach(p => {
                p.classList.remove('active');
                p.setAttribute('aria-selected', 'false');
            });
            const selectedPill = e.currentTarget;
            selectedPill.classList.add('active');
            selectedPill.setAttribute('aria-selected', 'true');
            state.filters.category = selectedPill.dataset.category;
            renderFeed();
        });
    });

    // Error retry button
    retryBtn.addEventListener('click', () => fetchReleaseNotes(true));
    
    // Empty reset button
    resetFiltersBtn.addEventListener('click', () => {
        searchInput.value = '';
        state.filters.query = '';
        clearSearchBtn.style.display = 'none';
        state.filters.category = 'all';
        filterPills.forEach(p => {
            p.classList.remove('active');
            p.setAttribute('aria-selected', 'false');
            if (p.dataset.category === 'all') {
                p.classList.add('active');
                p.setAttribute('aria-selected', 'true');
            }
        });
        renderFeed();
    });

    // Modal Close
    closeModalBtn.addEventListener('click', closeTweetModal);
    tweetModal.addEventListener('click', (e) => {
        if (e.target === tweetModal) closeTweetModal();
    });

    // Tweet Input Editor
    tweetTextarea.addEventListener('input', (e) => {
        const text = e.target.value;
        updateTweetComposerUI(text);
    });

    // Copy Tweet button
    copyTweetBtn.addEventListener('click', () => {
        const text = tweetTextarea.value;
        navigator.clipboard.writeText(text).then(() => {
            const originalHTML = copyTweetBtn.innerHTML;
            copyTweetBtn.innerHTML = `<i data-lucide="check" class="btn-icon"></i><span>Copied!</span>`;
            lucide.createIcons();
            setTimeout(() => {
                copyTweetBtn.innerHTML = originalHTML;
                lucide.createIcons();
            }, 2000);
        });
    });

    // Publish Tweet button
    publishTweetBtn.addEventListener('click', () => {
        const text = tweetTextarea.value;
        const twitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`;
        window.open(twitterUrl, '_blank', 'noopener,noreferrer');
    });
}

// Fetch Release Notes
async function fetchReleaseNotes(force = false) {
    showLoading();
    updateSyncBadge('syncing', 'Syncing...');
    
    try {
        const response = await fetch(`/api/release-notes?force=${force}`);
        const result = await response.json();
        
        if (result.success) {
            state.feedTitle = result.data.title;
            state.lastFetched = result.last_fetched;
            state.source = result.source;
            
            // Parse and structure individual updates
            processFeedEntries(result.data.entries);
            
            showContent();
            updateSyncBadge('online', getSyncBadgeText());
            renderFeed();
        } else {
            throw new Error(result.error || 'Failed to parse release feed');
        }
    } catch (err) {
        console.error(err);
        showError(err.message);
        updateSyncBadge('offline', 'Sync Error');
    }
}

// Process XML Feed Entries
function processFeedEntries(entries) {
    const allUpdates = [];
    const parser = new DOMParser();
    
    entries.forEach(entry => {
        const dateText = entry.title;
        const entryLink = entry.link;
        const contentHtml = entry.content;
        
        if (!contentHtml) return;
        
        const doc = parser.parseFromString(contentHtml, 'text/html');
        const children = Array.from(doc.body.children);
        
        let currentCategory = 'announcement';
        let currentContentNodes = [];
        
        children.forEach(child => {
            if (child.tagName === 'H3') {
                // Save previous update block
                if (currentContentNodes.length > 0) {
                    allUpdates.push(createUpdateItem(currentCategory, currentContentNodes, dateText, entryLink));
                    currentContentNodes = [];
                }
                currentCategory = child.textContent.trim();
            } else {
                currentContentNodes.push(child);
            }
        });
        
        // Push remaining content block
        if (currentContentNodes.length > 0) {
            allUpdates.push(createUpdateItem(currentCategory, currentContentNodes, dateText, entryLink));
        }
        
        // Sane fallback if the entry has content but no H3 tags
        if (allUpdates.length === 0 && contentHtml.trim() !== '') {
            allUpdates.push({
                id: generateId(),
                category: 'announcement',
                categoryRaw: 'Announcement',
                htmlContent: contentHtml,
                textContent: doc.body.textContent.trim().replace(/\s+/g, ' '),
                date: dateText,
                link: entryLink
            });
        }
    });
    
    state.updates = allUpdates;
}

// Helper to construct a single update item object
function createUpdateItem(categoryRaw, nodes, dateText, entryLink) {
    const tempDiv = document.createElement('div');
    nodes.forEach(n => tempDiv.appendChild(n.cloneNode(true)));
    
    // Normalize category
    const categoryLower = categoryRaw.toLowerCase();
    let category = 'announcement';
    if (categoryLower.includes('feature')) category = 'feature';
    else if (categoryLower.includes('issue')) category = 'issue';
    else if (categoryLower.includes('change')) category = 'change';
    else if (categoryLower.includes('deprecation')) category = 'deprecation';
    
    return {
        id: generateId(),
        category: category,
        categoryRaw: categoryRaw,
        htmlContent: tempDiv.innerHTML,
        textContent: tempDiv.textContent.trim().replace(/\s+/g, ' '),
        date: dateText,
        link: entryLink
    };
}

// Helper: Generate Unique ID
function generateId() {
    return 'update_' + Math.random().toString(36).substr(2, 9);
}

// Helper: Sync Status badge text
function getSyncBadgeText() {
    const timeString = new Date(state.lastFetched * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const sourceLabel = state.source === 'cache' || state.source === 'fallback_cache' ? 'Cached' : 'Synced';
    return `${sourceLabel} ${timeString}`;
}

// Update Sync Badge UI
function updateSyncBadge(status, text) {
    syncStatusEl.className = `sync-badge ${status}`;
    syncStatusEl.querySelector('.status-text').textContent = text;
}

// Render release feed UI
function renderFeed() {
    // Filter updates
    const filtered = state.updates.filter(update => {
        // Category filter
        const matchCategory = state.filters.category === 'all' || update.category === state.filters.category;
        
        // Search query filter
        const matchSearch = !state.filters.query || 
            update.textContent.toLowerCase().includes(state.filters.query.toLowerCase()) ||
            update.categoryRaw.toLowerCase().includes(state.filters.query.toLowerCase()) ||
            update.date.toLowerCase().includes(state.filters.query.toLowerCase());
            
        return matchCategory && matchSearch;
    });
    
    if (filtered.length === 0) {
        releaseFeedEl.style.display = 'none';
        emptyContainer.style.display = 'flex';
        return;
    }
    
    emptyContainer.style.display = 'none';
    releaseFeedEl.style.display = 'block';
    releaseFeedEl.innerHTML = '';
    
    // Group by Date
    const grouped = {};
    filtered.forEach(item => {
        if (!grouped[item.date]) grouped[item.date] = [];
        grouped[item.date].push(item);
    });
    
    // Build HTML DOM
    for (const date in grouped) {
        const dateGroup = document.createElement('div');
        dateGroup.className = 'date-group';
        
        const dateMilestone = document.createElement('div');
        dateMilestone.className = 'date-milestone';
        dateMilestone.innerHTML = `<span class="date-pill">${date}</span>`;
        dateGroup.appendChild(dateMilestone);
        
        const cardsList = document.createElement('div');
        cardsList.className = 'update-cards-list';
        
        grouped[date].forEach(item => {
            const card = document.createElement('div');
            card.className = `update-card ${state.selectedUpdate && state.selectedUpdate.id === item.id ? 'selected' : ''}`;
            card.dataset.id = item.id;
            
            card.innerHTML = `
                <div class="update-card-header">
                    <span class="category-tag ${item.category}">${item.categoryRaw}</span>
                    <div class="card-select-wrapper" title="Select this update to Tweet">
                        <span class="custom-checkbox">
                            <i data-lucide="check" class="check-icon"></i>
                        </span>
                        <span>Select Update</span>
                    </div>
                </div>
                <div class="update-card-content">
                    ${item.htmlContent}
                </div>
                <div class="update-card-footer">
                    <div class="card-utility-links">
                        <button class="btn-utility btn-copy-link" data-link="${item.link}" title="Copy direct link to release notes">
                            <i data-lucide="link" class="utility-icon"></i>
                            <span>Copy Link</span>
                        </button>
                    </div>
                    <button class="btn-card-tweet" title="Share this specific update on X/Twitter">
                        <i data-lucide="twitter" class="utility-icon"></i>
                        <span>Tweet Update</span>
                    </button>
                </div>
            `;
            
            // Event listener to select/toggle card on checkbox or body click (excluding interactive children)
            card.addEventListener('click', (e) => {
                if (e.target.closest('a') || e.target.closest('button')) {
                    return; // Avoid triggering select when clicking links or utility buttons
                }
                toggleCardSelection(item);
            });
            
            // Copy Link button event listener
            const copyLinkBtn = card.querySelector('.btn-copy-link');
            copyLinkBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const link = copyLinkBtn.dataset.link;
                navigator.clipboard.writeText(link).then(() => {
                    const btnSpan = copyLinkBtn.querySelector('span');
                    const originalText = btnSpan.textContent;
                    btnSpan.textContent = 'Copied!';
                    setTimeout(() => { btnSpan.textContent = originalText; }, 2000);
                });
            });
            
            // Tweet Update button event listener
            const tweetCardBtn = card.querySelector('.btn-card-tweet');
            tweetCardBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                openTweetModal(item);
            });
            
            cardsList.appendChild(card);
        });
        
        dateGroup.appendChild(cardsList);
        releaseFeedEl.appendChild(dateGroup);
    }
    
    // Instantly create icons for the newly rendered cards
    lucide.createIcons();
}

// Card Selection Manager
function toggleCardSelection(updateItem) {
    const previouslySelectedId = state.selectedUpdate ? state.selectedUpdate.id : null;
    
    if (state.selectedUpdate && state.selectedUpdate.id === updateItem.id) {
        state.selectedUpdate = null;
    } else {
        state.selectedUpdate = updateItem;
        // Auto open tweet composer modal when they select it
        setTimeout(() => openTweetModal(updateItem), 250);
    }
    
    // Rerender just the selections rather than re-creating the entire list for smoother UI
    const cards = document.querySelectorAll('.update-card');
    cards.forEach(c => {
        const cid = c.dataset.id;
        if (state.selectedUpdate && cid === state.selectedUpdate.id) {
            c.classList.add('selected');
        } else {
            c.classList.remove('selected');
        }
    });
}

// Open Tweet Composer Modal
function openTweetModal(updateItem) {
    state.selectedUpdate = updateItem;
    
    // Match selections in cards list
    const cards = document.querySelectorAll('.update-card');
    cards.forEach(c => {
        if (c.dataset.id === updateItem.id) {
            c.classList.add('selected');
        } else {
            c.classList.remove('selected');
        }
    });

    const tweetText = generateDefaultTweetText(updateItem);
    tweetTextarea.value = tweetText;
    updateTweetComposerUI(tweetText);
    
    tweetModal.classList.add('open');
    tweetModal.style.display = 'flex';
    tweetTextarea.focus();
    tweetTextarea.setSelectionRange(0, 0); // Put cursor at the start
    
    // Re-initialize modal icons
    lucide.createIcons();
}

// Close Tweet Composer Modal
function closeTweetModal() {
    tweetModal.classList.remove('open');
    setTimeout(() => {
        tweetModal.style.display = 'none';
    }, 200);
}

// Generate X-compliant Tweet Text (280 characters limit)
function generateDefaultTweetText(update) {
    const emojiMap = {
        'feature': '📢 BigQuery Feature',
        'issue': '⚠️ BigQuery Issue',
        'change': '⚙️ BigQuery Change',
        'deprecation': '🚫 BigQuery Deprecate',
        'announcement': '💡 BigQuery Update'
    };
    
    const categoryText = emojiMap[update.category] || '💡 BigQuery Update';
    const header = `${categoryText} (${update.date}):\n\n`;
    
    // Generate clean text with markdown links replaced or removed
    let cleanedText = update.textContent;
    // Replace multiple spaces with single space
    cleanedText = cleanedText.replace(/\s+/g, ' ');
    
    const footer = `\n\nRead details: ${update.link}`;
    
    // Calculate space for description
    const maxDescLength = 280 - (header.length + footer.length);
    
    let descriptionText = cleanedText;
    if (descriptionText.length > maxDescLength) {
        descriptionText = descriptionText.substring(0, maxDescLength - 3) + '...';
    }
    
    return `${header}${descriptionText}${footer}`;
}

// Update Modal Composer UI (Previews, counts, warnings)
function updateTweetComposerUI(text) {
    // Render link previews in the mock Twitter body text block
    const urlPattern = /(https?:\/\/[^\s]+)/g;
    const formattedPreview = text.replace(urlPattern, (url) => `<a href="${url}" target="_blank">${url}</a>`);
    tweetPreviewText.innerHTML = formattedPreview;
    
    // Character counter
    const length = text.length;
    charCountEl.textContent = length;
    
    if (length > 280) {
        charCountEl.className = 'character-counter error';
        charWarningEl.style.display = 'flex';
        publishTweetBtn.disabled = true;
        publishTweetBtn.style.opacity = 0.5;
        publishTweetBtn.style.pointerEvents = 'none';
    } else {
        publishTweetBtn.disabled = false;
        publishTweetBtn.style.opacity = 1;
        publishTweetBtn.style.pointerEvents = 'auto';
        charWarningEl.style.display = 'none';
        if (length > 260) {
            charCountEl.className = 'character-counter warning';
        } else {
            charCountEl.className = 'character-counter';
        }
    }
}

// UI State Toggles
function showLoading() {
    skeletonsEl.style.display = 'flex';
    releaseFeedEl.style.display = 'none';
    errorContainer.style.display = 'none';
    emptyContainer.style.display = 'none';
    refreshIcon.classList.add('spinning');
    refreshBtn.disabled = true;
}

function showContent() {
    skeletonsEl.style.display = 'none';
    releaseFeedEl.style.display = 'block';
    errorContainer.style.display = 'none';
    emptyContainer.style.display = 'none';
    refreshIcon.classList.remove('spinning');
    refreshBtn.disabled = false;
}

function showError(msg) {
    skeletonsEl.style.display = 'none';
    releaseFeedEl.style.display = 'none';
    emptyContainer.style.display = 'none';
    errorContainer.style.display = 'flex';
    errorMessageEl.textContent = msg || 'Could not load release notes.';
    refreshIcon.classList.remove('spinning');
    refreshBtn.disabled = false;
}
