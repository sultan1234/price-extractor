let extractedValues = {};
let lastUpdateTime = null;
let openTabs = new Set();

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
  
  // Keep only last 1000 records to prevent storage bloat
  if (history.length > 1000) {
    history.splice(0, history.length - 1000);
  }
  
  await chrome.storage.local.set({ [storageKey]: history });
}

// Function to update open tabs list
async function updateOpenTabs() {
  const tabs = await chrome.tabs.query({});
  openTabs.clear();
  tabs.forEach(tab => {
    if (tab.url) {
      openTabs.add(tab.url);
    }
  });
}

// Initial tabs update
updateOpenTabs();

// Initialize config from file if storage is empty
async function initializeConfig() {
  const { config } = await chrome.storage.local.get('config');
  if (!config) {
    try {
      const response = await fetch(chrome.runtime.getURL('config.json'));
      const defaultConfig = await response.json();
      await chrome.storage.local.set({ config: defaultConfig });
    } catch (error) {
      console.error('Error initializing config:', error);
    }
  }
}

// Call initialize on install or update
chrome.runtime.onInstalled.addListener(initializeConfig);

// Function to save config
async function saveConfigFile(configContent) {
  try {
    const config = JSON.parse(configContent);
    await chrome.storage.local.set({ config });
    return { success: true };
  } catch (error) {
    console.error('Error saving config:', error);
    return { success: false, error: error.message };
  }
}

async function fetchConfig() {
  const { config } = await chrome.storage.local.get('config');
  return config;
}

function evaluateFormula(formula, values) {
  if (!formula) return null;
  
  try {
    // Replace variable names with their values
    let expression = formula;
    for (const [key, value] of Object.entries(values)) {
      const regex = new RegExp('\\b' + key + '\\b', 'g');
      expression = expression.replace(regex, value === null ? '0' : value.toString());
    }

    // Simple tokenizer and evaluator for basic math expressions
    function evaluate(expr) {
      // Remove all spaces
      expr = expr.replace(/\s+/g, '');
      
      // Split into tokens (numbers and operators)
      const tokens = expr.match(/(\d*\.?\d+|[-+*/()])/g);
      if (!tokens) return 0;

      // Convert infix to postfix notation (Shunting Yard Algorithm)
      const precedence = { '+': 1, '-': 1, '*': 2, '/': 2 };
      const output = [];
      const operators = [];

      for (const token of tokens) {
        if (!isNaN(token)) {
          output.push(parseFloat(token));
        } else if (token === '(') {
          operators.push(token);
        } else if (token === ')') {
          while (operators.length && operators[operators.length - 1] !== '(') {
            output.push(operators.pop());
          }
          operators.pop(); // Remove '('
        } else {
          while (
            operators.length && 
            operators[operators.length - 1] !== '(' && 
            precedence[operators[operators.length - 1]] >= precedence[token]
          ) {
            output.push(operators.pop());
          }
          operators.push(token);
        }
      }

      while (operators.length) {
        output.push(operators.pop());
      }

      // Evaluate postfix expression
      const stack = [];
      for (const token of output) {
        if (typeof token === 'number') {
          stack.push(token);
        } else {
          const b = stack.pop();
          const a = stack.pop();
          switch (token) {
            case '+': stack.push(a + b); break;
            case '-': stack.push(a - b); break;
            case '*': stack.push(a * b); break;
            case '/': stack.push(a / b); break;
          }
        }
      }

      return stack[0];
    }

    const result = evaluate(expression);
    return typeof result === 'number' ? result.toFixed(2) : 'Error';
  } catch (error) {
    console.error('Error evaluating formula:', error);
    return 'Error';
  }
}

async function extractElements(tabId, url) {
  const config = await fetchConfig();
  if (!config) return;

  const website = config.websites.find(site => url.includes(site.url));
  
  if (website) {
    try {
      // First, extract values from DOM
      const results = await chrome.scripting.executeScript({
        target: { tabId },
        func: (elements) => {
          const values = {};
          for (const element of elements) {
            if (element.xpath) {
              const result = document.evaluate(
                element.xpath, 
                document, 
                null, 
                XPathResult.FIRST_ORDERED_NODE_TYPE, 
                null
              );
              const node = result.singleNodeValue;
              values[element.key] = node ? parseFloat(node.textContent.trim().replace(/[^0-9.-]+/g, '')) : null;
            }
          }
          return values;
        },
        args: [website.elements]
      });

      const extractedData = results[0].result;
      
      // Then, calculate formula-based values
      const processedValues = {};
      for (const element of website.elements) {
        if (element.formula) {
          // Calculate formula-based value
          const value = evaluateFormula(element.formula, extractedData);
          processedValues[element.key] = {
            value: value,
            displayTitle: element.displayTitle
          };
        } else {
          // Use extracted value
          processedValues[element.key] = {
            value: extractedData[element.key],
            displayTitle: element.displayTitle
          };
        }
      }

      extractedValues[website.url] = processedValues;
      lastUpdateTime = new Date().toLocaleString();
      
      // Save historical data if enabled
      await saveHistoricalData(website, processedValues);
    } catch (error) {
      console.error('Error extracting elements:', error);
    }
  }
}

async function refreshAllTabs() {
  await updateOpenTabs();
  const tabs = await chrome.tabs.query({});
  for (const tab of tabs) {
    await extractElements(tab.id, tab.url);
  }
  return { values: extractedValues, lastUpdate: lastUpdateTime, openTabs: Array.from(openTabs) };
}

// Listen for tab updates
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete') {
    await updateOpenTabs();
    await extractElements(tabId, tab.url);
  }
});

// Listen for tab removals
chrome.tabs.onRemoved.addListener(async () => {
  await updateOpenTabs();
});

// Handle messages from popup
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'getValues') {
    sendResponse({ 
      values: extractedValues, 
      lastUpdate: lastUpdateTime,
      openTabs: Array.from(openTabs)
    });
  } else if (request.action === 'saveConfig') {
    saveConfigFile(request.config)
      .then(result => sendResponse(result));
    return true; // Required for async response
  } else if (request.action === 'refreshData') {
    refreshAllTabs()
      .then(result => sendResponse(result));
    return true; // Required for async response
  }
  return true;
});
