import { showView } from '../core/navigation.js';
import { updateStatus, getActiveTab } from '../core/utils.js';

export const initServingDomain = () => {
  document.getElementById('getServingDomainBtn')?.addEventListener('click', () => {
    runScan();
  });

  document.getElementById('clearAllBlocksBtn')?.addEventListener('click', async () => {
    try {
      updateStatus("Clearing all active domain blocks...", "info");

      const dynamicRules = await chrome.declarativeNetRequest.getDynamicRules();
      const dynamicRuleIds = dynamicRules.map(r => r.id);

      const sessionRules = await chrome.declarativeNetRequest.getSessionRules();
      const sessionRuleIds = sessionRules.map(r => r.id);

      if (dynamicRuleIds.length > 0) {
        await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: dynamicRuleIds });
      }

      if (sessionRuleIds.length > 0) {
        await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: sessionRuleIds });
      }

      const store = await chrome.storage.session.get(null);
      const keysToRemove = Object.keys(store).filter(k => k.startsWith('blockedDomain_'));
      if (keysToRemove.length > 0) {
        await chrome.storage.session.remove(keysToRemove);
      }

      const totalCleared = dynamicRuleIds.length + sessionRuleIds.length;
      if (totalCleared > 0) {
        updateStatus(`Successfully removed ${totalCleared} blocking rule(s).`, "success");
      } else {
        updateStatus("No active domain blocks were found.", "info");
      }

      setTimeout(() => updateStatus(""), 3500);
    } catch (err) {
      console.error("Error clearing domain blocks:", err);
      updateStatus(`Failed to clear blocks: ${err.message}`, "error");
    }
  });
};

const runScan = async () => {
  const tab = await getActiveTab();
  if (!tab || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('about:')) {
    updateStatus("Cannot inspect serving domain on restricted browser pages.", "warning");
    return;
  }

  updateStatus("Detecting Admiral Serving Domain...", "info");

  chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: "MAIN",
    func: () => {
      const detectedDomains = new Set();
      const pageHost = window.location.hostname.replace(/^www\./, '');

      // Exclude root publisher host, but ALLOW first-party CNAME subdomains (e.g. metrics.publisher.com)
      const isValidServingHost = (hostname) => {
        if (!hostname) return false;
        const cleanHost = hostname.replace(/^www\./, '');
        return cleanHost !== pageHost;
      };

      const tryAddUrl = (urlStr) => {
        if (typeof urlStr !== 'string') return;
        if (!urlStr.startsWith('http://') && !urlStr.startsWith('https://')) return;
        try {
          const parsed = new URL(urlStr);
          if (isValidServingHost(parsed.hostname)) {
            detectedDomains.add(parsed.hostname);
          }
        } catch (e) {}
      };

      // 1. Check Performance Timeline for Admiral script/beacon endpoints
      if (window.performance) {
        const resources = performance.getEntriesByType('resource');
        resources.forEach(r => {
          if (
            r.initiatorType === 'script' &&
            (/\/scripts\/[a-z0-9]+\/[a-z0-9]+\.js/i.test(r.name) || r.name.includes('/dist/') || r.name.includes('getadmiral.com'))
          ) {
            tryAddUrl(r.name);
          }
        });
      }

      // 2. Scan DOM <script> tags
      if (detectedDomains.size === 0) {
        const scripts = Array.from(document.querySelectorAll('script[src]'));
        scripts.forEach(s => {
          if (
            s.src.includes('getadmiral.com') ||
            s.getAttribute('data-forced-by') ||
            /\/scripts\/[a-z0-9]+\/[a-z0-9]+\.js/i.test(s.src)
          ) {
            tryAddUrl(s.src);
          }
        });
      }

      // 3. Fallback: Scan window.admiral internal objects
      if (detectedDomains.size === 0 && window.admiral) {
        const scanObjForUrls = (obj, depth = 0) => {
          if (!obj || typeof obj !== 'object' || depth > 3) return;
          for (const key in obj) {
            try {
              const val = obj[key];
              if (typeof val === 'string') {
                tryAddUrl(val);
              } else if (typeof val === 'object' && val !== null) {
                Object.keys(val).forEach(k => tryAddUrl(k));
                scanObjForUrls(val, depth + 1);
              }
            } catch (e) {}
          }
        };

        scanObjForUrls(window.admiral.a || window.admiral.p || window.admiral);
      }

      return Array.from(detectedDomains);
    }
  }, async (results) => {
    if (chrome.runtime.lastError) {
      updateStatus(`Access Error: ${chrome.runtime.lastError.message}`, "error");
      return;
    }

    const domains = results?.[0]?.result || [];
    const primaryDomain = domains[0];

    if (!primaryDomain) {
      updateStatus("Admiral serving domain not detected on active page.", "warning");
      return;
    }

    // Clear "Detecting..." banner before showing results
    updateStatus("");

    // Check actual declarativeNetRequest rules so state is accurate across all tabs
    const dynamicRules = await chrome.declarativeNetRequest.getDynamicRules();
    const isBlocked = dynamicRules.some(r => r.condition?.urlFilter?.includes(primaryDomain));

    renderResult(primaryDomain, isBlocked, tab.id);
  });
};

const renderResult = (domain, isBlocked, tabId) => {
  const html = `
    <div style="font-size: 10px; text-transform: uppercase; color: var(--text-muted); font-weight: 700; margin-bottom: 6px;">Configured Serving Domain</div>
    <div style="font-size: 15px; color: var(--emerald-accent); font-weight: 800; margin-bottom: 12px; word-break: break-all;">${domain}</div>
    
    ${isBlocked ? `
      <div style="padding: 8px; background: rgba(239, 68, 68, 0.1); border: 1px solid #ef4444; border-radius: 6px; font-size: 11px; color: #ef4444; margin-bottom: 12px; text-align: left;">
        🛑 Requests to <strong>${domain}</strong> are currently BLOCKED for this session.
      </div>
      <button id="toggleBlockBtn" class="primary-btn" style="background: var(--surface-card); border: 1px solid var(--border-color); color: var(--text-main); width: 100%;">
        ▶️ End Session (Unblock Requests)
      </button>
    ` : `
      <button id="toggleBlockBtn" class="primary-btn" style="background: #ef4444; color: #fff; width: 100%;">
        🚫 Block Requests From This Domain
      </button>
    `}

    <button id="resultBackToMenuBtn" class="primary-btn" style="margin-top: 8px; background: var(--surface-card); border: 1px solid var(--border-color); color: var(--text-main); width: 100%;">
      ⬅️ Back to Dev Tools
    </button>
  `;

  showView('result', html);

  document.getElementById('resultBackToMenuBtn')?.addEventListener('click', () => showView('menu'));

  document.getElementById('toggleBlockBtn')?.addEventListener('click', async () => {
    const action = isBlocked ? 'unblockServingDomain' : 'blockServingDomain';
    
    chrome.runtime.sendMessage({ action, domain }, async (res) => {
      if (res?.success) {
        const sessionKey = `blockedDomain_${tabId}`;
        if (isBlocked) {
          await chrome.storage.session.remove([sessionKey]);
        } else {
          await chrome.storage.session.set({ [sessionKey]: domain });
        }
        renderResult(domain, !isBlocked, tabId);
      } else {
        updateStatus(`Failed to update blocking rule: ${res?.error || 'Unknown error'}`, "error");
      }
    });
  });
};