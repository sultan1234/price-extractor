let currentConfig = null;

async function fetchConfig() {
  const { config } = await chrome.storage.local.get('config');
  currentConfig = config;
  return currentConfig;
}

async function displayValues() {
  const contentDiv = document.getElementById('content');
  const lastUpdateDiv = document.getElementById('lastUpdate');
  const config = await fetchConfig();
  
  // Clear loading message
  contentDiv.innerHTML = '';

  // Get stored values from background script
  chrome.runtime.sendMessage({ action: 'getValues' }, (response) => {
    if (response && response.values) {
      if (response.lastUpdate) {
        lastUpdateDiv.textContent = `Last updated: ${response.lastUpdate}`;
      }

      config.websites.forEach(website => {
        const values = response.values[website.url];
        const isTabOpen = response.openTabs.some(url => url.includes(website.url));
        
        const websiteContainer = document.createElement('div');
        websiteContainer.className = `website-container ${isTabOpen ? '' : 'disabled'}`;
        
        const titleDiv = document.createElement('div');
        titleDiv.className = 'website-title';
        titleDiv.textContent = website.title;
        websiteContainer.appendChild(titleDiv);

        const elementsDiv = document.createElement('div');
        elementsDiv.className = 'elements-container';

        website.elements.forEach(element => {
          const elementDiv = document.createElement('div');
          elementDiv.className = 'element-row';
          
          const elementValue = values && values[element.key] ? formatValue(values[element.key].value) : 'N/A';
          elementDiv.innerHTML = `
            <span class="element-title">${element.displayTitle}:</span>
            <span class="element-value">${elementValue}</span>
          `;
          
          elementsDiv.appendChild(elementDiv);
        });

        websiteContainer.appendChild(elementsDiv);
        contentDiv.appendChild(websiteContainer);
      });
    }
  });
}

function formatValue(value) {
  if (value === 'N/A') return value;
  // Format number with commas for thousands
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function initConfigEditor() {
  const configEditor = document.getElementById('configEditor');
  const errorMessage = document.getElementById('errorMessage');
  const saveButton = document.getElementById('saveConfig');
  const reloadButton = document.getElementById('reloadConfig');

  // Load initial config
  loadConfig();

  saveButton.addEventListener('click', async () => {
    try {
      const configText = configEditor.value;
      const newConfig = JSON.parse(configText);
      
      // Validate config structure
      if (!validateConfig(newConfig)) {
        throw new Error('Invalid config structure. Please check the format.');
      }

      // Send config to background script for saving
      chrome.runtime.sendMessage(
        { 
          action: 'saveConfig', 
          config: configText 
        },
        (response) => {
          if (response.success) {
            errorMessage.style.display = 'none';
            alert('Config saved successfully! The extension will now reload.');
            chrome.runtime.reload();
          } else {
            throw new Error('Failed to save config: ' + (response.error || 'Unknown error'));
          }
        }
      );
    } catch (error) {
      errorMessage.textContent = error.message;
      errorMessage.style.display = 'block';
    }
  });

  reloadButton.addEventListener('click', loadConfig);
}

function initRefreshButton() {
  const refreshButton = document.getElementById('refreshData');
  const contentDiv = document.getElementById('content');
  const lastUpdateDiv = document.getElementById('lastUpdate');

  refreshButton.addEventListener('click', () => {
    // Show loading state
    contentDiv.innerHTML = '<div class="loading">Refreshing values...</div>';
    refreshButton.disabled = true;
    refreshButton.innerHTML = '<i class="material-icons">refresh</i> Refreshing...';

    chrome.runtime.sendMessage({ action: 'refreshData' }, (response) => {
      refreshButton.disabled = false;
      refreshButton.innerHTML = '<i class="material-icons">refresh</i> Refresh Data';
      
      if (response && response.values) {
        displayValues();
      }
    });
  });
}

function validateConfig(config) {
  if (!config.websites || !Array.isArray(config.websites)) {
    return false;
  }

  return config.websites.every(website => {
    return (
      website.url &&
      website.title &&
      Array.isArray(website.elements) &&
      website.elements.every(element => 
        element.key && 
        element.xpath && 
        element.displayTitle
      )
    );
  });
}

async function loadConfig() {
  const configEditor = document.getElementById('configEditor');
  const errorMessage = document.getElementById('errorMessage');
  
  try {
    const { config } = await chrome.storage.local.get('config');
    configEditor.value = JSON.stringify(config, null, 2);
    errorMessage.style.display = 'none';
  } catch (error) {
    errorMessage.textContent = 'Error loading config: ' + error.message;
    errorMessage.style.display = 'block';
  }
}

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
    });
  });
}

// Theme management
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

document.addEventListener('DOMContentLoaded', async () => {
  const refreshButton = document.getElementById('refreshButton');
  const lastUpdateSpan = document.getElementById('lastUpdate');
  const nextUpdateSpan = document.getElementById('nextUpdate');
  const autoRefreshToggle = document.getElementById('autoRefreshToggle');
  const refreshInterval = document.getElementById('refreshInterval');
  const configEditor = document.getElementById('configEditor');
  const errorMessage = document.getElementById('errorMessage');
  const successMessage = document.getElementById('successMessage');
  const themeToggle = document.getElementById('themeToggle');
  const pinToggle = document.getElementById('pinToggle');
  
  let refreshTimer = null;
  let nextUpdateTime = null;

  // Initialize tabs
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

  // Config editor functions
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

  async function saveConfig() {
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'saveConfig',
        config: configEditor.value
      });

      if (response.success) {
        errorMessage.style.display = 'none';
        successMessage.style.display = 'block';
        
        // Hide success message after 3 seconds
        setTimeout(() => {
          successMessage.style.display = 'none';
        }, 3000);
        
        refreshData(); // Refresh data with new config
      } else {
        throw new Error(response.error || 'Failed to save config');
      }
    } catch (error) {
      errorMessage.textContent = 'Error saving config: ' + error.message;
      errorMessage.style.display = 'block';
      successMessage.style.display = 'none';
    }
  }

  function formatValue(value) {
    if (value === 'N/A') return value;
    return Number(value).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    });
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
    if (response.values) {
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

    if (response.lastUpdate) {
      lastUpdateSpan.textContent = response.lastUpdate;
    }
  }

  // Event Listeners
  refreshButton.addEventListener('click', refreshData);
  
  autoRefreshToggle.addEventListener('change', (e) => {
    if (e.target.checked) {
      startAutoRefresh();
    } else {
      stopAutoRefresh();
    }
  });
  
  refreshInterval.addEventListener('change', () => {
    if (autoRefreshToggle.checked) {
      startAutoRefresh(); // Restart with new interval
    }
  });

  // Config editor event listeners
  document.getElementById('saveConfig').addEventListener('click', saveConfig);
  document.getElementById('reloadConfig').addEventListener('click', loadConfig);

  // Load saved settings
  chrome.storage.local.get(['autoRefresh', 'refreshInterval'], (settings) => {
    if (settings.refreshInterval) {
      refreshInterval.value = settings.refreshInterval;
    }
    if (settings.autoRefresh) {
      autoRefreshToggle.checked = true;
      startAutoRefresh();
    }
  });

  // Initialize theme
  await initTheme();

  // Initialize pin state
  await initPinState();

  // Theme toggle event listener
  themeToggle.addEventListener('click', toggleTheme);

  // Pin functionality
  let isPinned = false;
  let pinnedWindow = null;

  async function togglePin() {
    if (!isPinned) {
      // Create a new window with the popup content
      const currentUrl = window.location.href;
      pinnedWindow = await chrome.windows.create({
        url: currentUrl,
        type: 'popup',
        width: 620,
        height: 600,
        focused: true
      });
      
      isPinned = true;
      pinToggle.classList.add('pinned');
      
      // Save pinned state
      await chrome.storage.local.set({ isPinned: true, pinnedWindowId: pinnedWindow.id });
      
      // Close the original popup
      window.close();
    } else {
      // Unpin - close the pinned window
      if (pinnedWindow) {
        await chrome.windows.remove(pinnedWindow.id);
      }
      isPinned = false;
      pinToggle.classList.remove('pinned');
      
      // Save unpinned state
      await chrome.storage.local.set({ isPinned: false, pinnedWindowId: null });
    }
  }

  // Check if this popup is already pinned
  async function initPinState() {
    try {
      // Check if we're already in a pinned window
      const currentWindow = await chrome.windows.getCurrent();
      const { isPinned: savedPinState, pinnedWindowId } = await chrome.storage.local.get(['isPinned', 'pinnedWindowId']);
      
      if (currentWindow.type === 'popup' && savedPinState && currentWindow.id === pinnedWindowId) {
        // We're in the pinned window
        isPinned = true;
        pinToggle.classList.add('pinned');
      } else if (savedPinState && pinnedWindowId) {
        try {
          // Check if the pinned window still exists
          await chrome.windows.get(pinnedWindowId);
        } catch (error) {
          // Window no longer exists, reset state
          await chrome.storage.local.set({ isPinned: false, pinnedWindowId: null });
        }
      }
    } catch (error) {
      console.error('Error initializing pin state:', error);
    }
  }

  // Listen for window close to clean up state
  window.addEventListener('beforeunload', async () => {
    if (isPinned) {
      await chrome.storage.local.set({ isPinned: false, pinnedWindowId: null });
    }
  });

  pinToggle.addEventListener('click', togglePin);

  // Initialize tabs
  initTabs();

  // Initial load - immediately refresh data when popup opens
  refreshData();
});
