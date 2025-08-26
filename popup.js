// --- Global state (scoped to this script) ---
let refreshTimer = null;
let nextUpdateTime = null;
let isPinned = false;

// --- DOM Element References ---
let websitesContainer, lastUpdateSpan, nextUpdateSpan, autoRefreshToggle, refreshInterval,
    refreshButton, configEditor, errorMessage, successMessage, themeToggle, pinToggle;

// --- Initialization ---

/**
 * Validates the structure of the configuration object.
 * @param {object} config The configuration object to validate.
 * @returns {boolean} True if the config is valid, false otherwise.
 */
function validateConfig(config) {
  try {
    // Check if config is valid JSON object
    if (!config || typeof config !== 'object') {
      console.error('Config is not a valid object');
      return false;
    }

    // Check if websites array exists
    if (!Array.isArray(config.websites)) {
      console.error('Config must contain a websites array');
      return false;
    }

    // Validate each website
    return config.websites.every((website, index) => {
      // Check required fields
      if (!website.url || typeof website.url !== 'string') {
        console.error(`Website at index ${index} is missing or has invalid URL`);
        return false;
      }

      // Title is required
      if (!website.title || typeof website.title !== 'string') {
        console.error(`Website at index ${index} is missing or has invalid title`);
        return false;
      }

      // Elements must be an array if it exists
      if (website.elements && !Array.isArray(website.elements)) {
        console.error(`Elements for website '${website.title}' must be an array`);
        return false;
      }

      // Validate elements if they exist
      if (website.elements) {
        const validElements = website.elements.every((element, elIndex) => {
          if (!element || typeof element !== 'object') {
            console.error(`Element at index ${elIndex} in website '${website.title}' is invalid`);
            return false;
          }
          
          // Key is required for elements
          if (!element.key || typeof element.key !== 'string') {
            console.error(`Element at index ${elIndex} in website '${website.title}' is missing key`);
            return false;
          }
          
          // xpath is required for elements
          if (element.xpath === undefined || element.xpath === null) {
            console.error(`Element '${element.key}' in website '${website.title}' is missing xpath`);
            return false;
          }
          
          // displayTitle is required for elements
          if (!element.displayTitle || typeof element.displayTitle !== 'string') {
            console.error(`Element '${element.key}' in website '${website.title}' is missing displayTitle`);
            return false;
          }
          
          return true;
        });
        
        if (!validElements) return false;
      }
      
      return true;
    });
  } catch (error) {
    console.error('Error validating config:', error);
    return false;
  }
}

/**
 * Initializes tab switching functionality.
 */
function initTabs() {
    const tabs = document.querySelectorAll('.tab');
    const tabPanels = document.querySelectorAll('.tab-panel');

    tabs.forEach(tab => {
      tab.addEventListener('click', () => {
        // Remove active class from all tabs and panels
        tabs.forEach(t => t.classList.remove('active'));
        tabPanels.forEach(panel => panel.classList.remove('active'));

        // Add active class to clicked tab and corresponding panel
        tab.classList.add('active');
        const tabName = tab.getAttribute('data-tab');
        document.getElementById(tabName + 'Tab').classList.add('active');

        // Load config if switching to config tab
        if (tabName === 'config') {
          loadConfig();
        }
      });
    });
}

/**
 * Loads the current configuration into the editor.
 */
async function loadConfig() {
    try {
      const { config } = await chrome.storage.local.get('config');
      configEditor.value = JSON.stringify(config, null, 2);
      errorMessage.style.display = 'none';
      successMessage.style.display = 'none';
    } catch (error) {
      errorMessage.textContent = 'Error loading config: ' + error.message;
      errorMessage.style.display = 'block';
      successMessage.style.display = 'none';
    }
}

/**
 * Saves the configuration from the editor.
 */
function saveConfig() {
    errorMessage.style.display = 'none';
    successMessage.style.display = 'none';
    
    try {
        // Try to parse the config
        let newConfig;
        try {
            newConfig = JSON.parse(configEditor.value);
        } catch (parseError) {
            throw new Error(`Invalid JSON: ${parseError.message}`);
        }

        // Ensure websites array exists
        if (!newConfig.websites || !Array.isArray(newConfig.websites)) {
            throw new Error('Config must contain a "websites" array');
        }

        // Add default saveHistory field if missing
        newConfig.websites.forEach(website => {
            if (website.saveHistory === undefined) {
                website.saveHistory = false;
            }
        });

        // Validate the config
        if (!validateConfig(newConfig)) {
            // The error should have been logged by validateConfig
            throw new Error('Invalid configuration. Please check the browser console for details.');
        }

        // Send to background script for saving
        chrome.runtime.sendMessage(
            { 
                action: 'saveConfig', 
                config: JSON.stringify(newConfig, null, 2) 
            },
            (response) => {
                if (chrome.runtime.lastError) {
                    showError('Extension error: ' + chrome.runtime.lastError.message);
                    return;
                }
                
                if (response && response.success) {
                    showSuccess('Configuration saved successfully!');
                    refreshData(); // Refresh data with new config
                } else {
                    showError(response?.error || 'Failed to save configuration');
                }
            }
        );
    } catch (error) {
        showError(error.message);
    }
}

function showError(message) {
    errorMessage.textContent = message;
    errorMessage.style.display = 'block';
    successMessage.style.display = 'none';
    console.error('Error:', message);
}

function showSuccess(message) {
    successMessage.textContent = message;
    successMessage.style.display = 'block';
    errorMessage.style.display = 'none';
    
    setTimeout(() => {
        successMessage.style.display = 'none';
    }, 3000);
}

function formatValue(value) {
    if (value === 'N/A') return value;
    return Number(value).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
  }

function sanitizeFileName(name) {
  return name.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();
}

function formatTimestamp(date) {
  return date.toISOString().replace('T', ' ').slice(0, 19);
}

async function saveHistoricalData(website, values) {
  if (!website.saveHistory || !values) return;
  
  const timestamp = new Date();
  const storageKey = `history_${sanitizeFileName(website.title)}`;
  
  const { [storageKey]: existingData } = await chrome.storage.local.get(storageKey);
  const history = existingData || [];
  
  const record = {
    timestamp: formatTimestamp(timestamp),
    ...Object.fromEntries(
      website.elements
        .filter(element => values[element.key])
        .map(element => [element.displayTitle, values[element.key].value])
    )
  };
  
  history.push(record);
  
  if (history.length > 1000) {
    history.splice(0, history.length - 1000);
  }
  
  await chrome.storage.local.set({ [storageKey]: history });
}

async function exportToCSV(websiteTitle) {
  const storageKey = `history_${sanitizeFileName(websiteTitle)}`;
  const { [storageKey]: history } = await chrome.storage.local.get(storageKey);
  
  if (!history || history.length === 0) {
    alert('No historical data found for ' + websiteTitle);
    return;
  }
  
  const headers = Object.keys(history[0]);
  const csvContent = [
    headers.join(','),
    ...history.map(record => 
      headers.map(header => 
        typeof record[header] === 'string' && record[header].includes(',') 
          ? `"${record[header]}"` 
          : record[header]
      ).join(',')
    )
  ].join('\n');
  
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const filename = `${sanitizeFileName(websiteTitle)}_history_${new Date().toISOString().slice(0, 10)}.csv`;
  
  const url = URL.createObjectURL(blob);
  chrome.downloads.download({
    url: url,
    filename: filename,
    saveAs: true
  }, (downloadId) => {
    if (chrome.runtime.lastError) {
      console.error('Download error:', chrome.runtime.lastError);
      alert('Export failed: ' + chrome.runtime.lastError.message);
    } else {
      console.log('Export successful, download ID:', downloadId);
    }
    URL.revokeObjectURL(url);
  });
}

async function clearHistory(websiteTitle) {
  if (confirm(`Are you sure you want to clear all historical data for ${websiteTitle}?`)) {
    const storageKey = `history_${sanitizeFileName(websiteTitle)}`;
    await chrome.storage.local.remove(storageKey);
    alert(`Historical data cleared for ${websiteTitle}`);
  }
}

function updateNextUpdateText() {
    if (!nextUpdateTime) {
      nextUpdateSpan.textContent = '';
      return;
    }
    
    const now = new Date();
    const timeLeft = Math.max(0, Math.ceil((nextUpdateTime - now) / 1000));
    
    if (timeLeft > 0) {
      nextUpdateSpan.textContent = `Next update in ${timeLeft}s`;
      requestAnimationFrame(updateNextUpdateText);
    } else {
      nextUpdateSpan.textContent = 'Updating...';
    }
  }

function startAutoRefresh() {
    const interval = Math.max(1, Math.min(3600, parseInt(refreshInterval.value) || 5)) * 1000;

    stopAutoRefresh();
    
    nextUpdateTime = new Date(Date.now() + interval);
    updateNextUpdateText();
    
    refreshTimer = setInterval(() => {
      refreshData();
      nextUpdateTime = new Date(Date.now() + interval);
      updateNextUpdateText();
    }, interval);
    
    // Save settings to storage
    chrome.storage.local.set({
      autoRefresh: true,
      refreshInterval: interval / 1000
    });
  }

function stopAutoRefresh() {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    nextUpdateTime = null;
    nextUpdateSpan.textContent = '';
    
    // Save settings to storage
    chrome.storage.local.set({
      autoRefresh: false
    });
  }

function refreshData() {
    refreshButton.disabled = true;
    chrome.runtime.sendMessage({ action: 'refreshData' }, response => {
      updateUI(response);
      refreshButton.disabled = false;
    });
  }

function openWebsite(url) {
    chrome.tabs.create({ url: url });
  }

async function updateUI(response) {
    if (response && response.values) {
      websitesContainer.innerHTML = '';

      const { config } = await chrome.storage.local.get('config');
      if (!config) return;

      config.websites.forEach(website => {
        const values = response.values[website.url];
        const isTabOpen = response.openTabs.some(url => url.includes(website.url));
        
        const websiteDiv = document.createElement('div');
        websiteDiv.className = `website-container ${isTabOpen ? '' : 'disabled'}`;
        
        const titleDiv = document.createElement('div');
        titleDiv.className = 'website-title';
        titleDiv.textContent = website.title;
        websiteDiv.appendChild(titleDiv);

        const elementsDiv = document.createElement('div');
        elementsDiv.className = 'elements-container';

        website.elements.forEach(element => {
          const elementDiv = document.createElement('div');
          elementDiv.className = 'element-row';
          
          const value = values && values[element.key] ? formatValue(values[element.key].value) : 'N/A';
          elementDiv.innerHTML = `
            <span class="element-title">${element.displayTitle}:</span>
            <span class="element-value">${value}</span>
          `;
          
          elementsDiv.appendChild(elementDiv);
        });

        websiteDiv.appendChild(elementsDiv);

        // Add history controls if history is enabled for this website
        if (website.saveHistory && isTabOpen) {
          const historyControls = document.createElement('div');
          historyControls.className = 'history-controls';
          historyControls.style.cssText = 'display: flex; gap: 8px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border-color);';
          
          const exportBtn = document.createElement('button');
          exportBtn.className = 'btn btn-secondary';
          exportBtn.style.cssText = 'font-size: 11px; padding: 4px 8px;';
          exportBtn.textContent = 'Export CSV';
          exportBtn.onclick = () => exportToCSV(website.title);
          
          const clearBtn = document.createElement('button');
          clearBtn.className = 'btn btn-secondary';
          clearBtn.style.cssText = 'font-size: 11px; padding: 4px 8px; background-color: #f44336; color: white;';
          clearBtn.textContent = 'Clear History';
          clearBtn.onclick = () => clearHistory(website.title);
          
          const historyIndicator = document.createElement('span');
          historyIndicator.style.cssText = 'font-size: 11px; color: var(--tab-active); margin-left: auto; align-self: center;';
          historyIndicator.textContent = '📊 History Enabled';
          
          historyControls.appendChild(exportBtn);
          historyControls.appendChild(clearBtn);
          historyControls.appendChild(historyIndicator);
          websiteDiv.appendChild(historyControls);
        }

        // Add open link button if tab is not open
        if (!isTabOpen) {
          const openLink = document.createElement('a');
          openLink.className = 'open-link';
          openLink.textContent = 'Open Website';
          openLink.href = '#';
          openLink.onclick = (e) => {
            e.preventDefault();
            openWebsite(website.url);
          };
          websiteDiv.appendChild(openLink);
        }

        websitesContainer.appendChild(websiteDiv);
      });
    }

    if (response && response.lastUpdate) {
      lastUpdateSpan.textContent = response.lastUpdate;
    }
  }

async function initTheme() {
  const { theme } = await chrome.storage.local.get('theme');
  if (theme === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.querySelector('#themeToggle .material-icons').textContent = 'light_mode';
  }
}

async function toggleTheme() {
  const { theme } = await chrome.storage.local.get('theme');
  const newTheme = theme === 'dark' ? 'light' : 'dark';
  await chrome.storage.local.set({ theme: newTheme });
  
  document.documentElement.setAttribute('data-theme', newTheme);
  document.querySelector('#themeToggle .material-icons').textContent = 
    newTheme === 'dark' ? 'light_mode' : 'dark_mode';
}

async function initPinState() {
  try {
    const currentWindow = await chrome.windows.getCurrent();
    const { isPinned: savedPinState, pinnedWindowId } = await chrome.storage.local.get(['isPinned', 'pinnedWindowId']);
    
    if (currentWindow.type === 'popup' && savedPinState && currentWindow.id === pinnedWindowId) {
      isPinned = true;
      pinToggle.classList.add('pinned');
    } else if (savedPinState && pinnedWindowId) {
      try {
        await chrome.windows.get(pinnedWindowId);
      } catch (error) {
        await chrome.storage.local.set({ isPinned: false, pinnedWindowId: null });
      }
    }
  } catch (error) {
    console.error('Error initializing pin state:', error);
  }
}

async function togglePin() {
  if (!isPinned) {
    // Pin the window
    const currentUrl = window.location.href;
    const pinnedWindow = await chrome.windows.create({
      url: currentUrl,
      type: 'popup',
      width: 620,
      height: 600,
      focused: true
    });
    
    await chrome.storage.local.set({ isPinned: true, pinnedWindowId: pinnedWindow.id });
    window.close();
  } else {
    // Unpin by closing the window. The 'beforeunload' listener will clean up storage.
    window.close();
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  // --- Get DOM Elements ---
  refreshButton = document.getElementById('refreshButton');
  lastUpdateSpan = document.getElementById('lastUpdate');
  nextUpdateSpan = document.getElementById('nextUpdate');
  autoRefreshToggle = document.getElementById('autoRefreshToggle');
  refreshInterval = document.getElementById('refreshInterval');
  configEditor = document.getElementById('configEditor');
  errorMessage = document.getElementById('errorMessage');
  successMessage = document.getElementById('successMessage');
  themeToggle = document.getElementById('themeToggle');
  pinToggle = document.getElementById('pinToggle');
  websitesContainer = document.getElementById('websitesContainer'); // Make sure this ID exists in your HTML

  // --- Initialize ---
  await initTheme();
  await initPinState();
  initTabs();

  // --- Set up Event Listeners ---
  refreshButton.addEventListener('click', refreshData);
  themeToggle.addEventListener('click', toggleTheme);
  pinToggle.addEventListener('click', togglePin);

  autoRefreshToggle.addEventListener('change', (e) => {
    if (e.target.checked) startAutoRefresh();
    else stopAutoRefresh();
  });
  
  refreshInterval.addEventListener('change', () => {
    if (autoRefreshToggle.checked) startAutoRefresh();
  });

  document.getElementById('saveConfig').addEventListener('click', saveConfig);
  document.getElementById('reloadConfig').addEventListener('click', loadConfig);

  window.addEventListener('beforeunload', async () => {
    if (isPinned) {
      await chrome.storage.local.set({ isPinned: false, pinnedWindowId: null });
    }
  });

  // --- Load saved settings and initial data ---
  chrome.storage.local.get(['autoRefresh', 'refreshInterval'], (settings) => {
    if (settings.refreshInterval) {
      refreshInterval.value = settings.refreshInterval;
    }
    if (settings.autoRefresh) {
      autoRefreshToggle.checked = true;
      startAutoRefresh();
    }
  });

  refreshData();
});
