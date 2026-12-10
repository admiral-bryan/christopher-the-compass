import { updateStatus, getActiveTab } from '../core/utils.js';

export const initTransact = () => {
  // Subscribe Handler
  document.getElementById('transactSubscribeBtn')?.addEventListener('click', () => {
    triggerTransactView('transact.subscribe');
  });

  // Login Handler
  document.getElementById('transactLoginBtn')?.addEventListener('click', () => {
    triggerTransactView('transact.login');
  });

  // Manage Handler
  document.getElementById('transactManageBtn')?.addEventListener('click', () => {
    triggerTransactView('transact.manage');
  });
};

/**
 * Builds view options object and executes admiral('show', viewName, options) in the page context
 */
const triggerTransactView = async (viewName) => {
  const tab = await getActiveTab();
  if (!tab || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('about:')) {
    updateStatus("Cannot trigger Transact views on restricted browser pages.", "warning");
    return;
  }

  // Parse UI Inputs
  const offerIdsInput = document.getElementById('transactOfferIdsInput')?.value.trim() || '';
  const returnUrlInput = document.getElementById('transactReturnUrlInput')?.value.trim() || '';
  const metadataRaw = document.getElementById('transactMetadataInput')?.value.trim() || '';
  const openInNewTab = document.getElementById('transactOpenInNewTab')?.checked || false;
  const giftMode = document.getElementById('transactGiftMode')?.checked || false;

  // Build the Options Object
  const options = {};

  if (offerIdsInput) {
    options.offerID = offerIdsInput;
  }

  if (returnUrlInput) {
    options.returnURL = returnUrlInput;
  }

  if (openInNewTab) {
    options.openInNewTab = true;
  }

  // 'gift' applies specifically to transact.subscribe
  if (giftMode && viewName === 'transact.subscribe') {
    options.gift = true;
  }

  // Safely parse JSON metadata input
  if (metadataRaw) {
    try {
      options.metadata = JSON.parse(metadataRaw);
    } catch (err) {
      updateStatus("Invalid Metadata JSON format. Please check syntax.", "error");
      return;
    }
  }

  updateStatus(`Opening ${viewName}...`, "info");

  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: "MAIN",
    func: (view, opts) => {
      if (typeof window.admiral === 'function') {
        window.admiral('show', view, opts);
        return { success: true };
      } else {
        return { success: false, reason: "window.admiral function not found on page." };
      }
    },
    args: [viewName, options]
  }, (results) => {
    if (chrome.runtime.lastError) {
      updateStatus(`Execution Error: ${chrome.runtime.lastError.message}`, "error");
      return;
    }

    const res = results?.[0]?.result;
    if (res?.success) {
      updateStatus(`Triggered ${viewName} successfully.`, "success");
      setTimeout(() => updateStatus(""), 3000);
    } else {
      updateStatus(res?.reason || `Failed to open ${viewName}`, "warning");
    }
  });
};