import { updateStatus, getActiveTab } from '../core/utils.js';

export const initForceCandidate = () => {
  const btn = document.getElementById('forceCandidateBtn');
  if (!btn) return;

  btn.addEventListener('click', async () => {
    const rawInput = document.getElementById('forceCandidateIdsInput')?.value || '';
    const candidateIDs = rawInput
      .split(',')
      .map(id => id.trim())
      .filter(Boolean);

    if (candidateIDs.length === 0) {
      updateStatus("Please enter at least one Candidate ID.", "warning");
      return;
    }

    const tab = await getActiveTab();
    if (!tab || !tab.url || tab.url.startsWith('chrome://') || tab.url.startsWith('about:')) {
      updateStatus("Cannot force candidates on restricted browser pages.", "warning");
      return;
    }

    updateStatus(`Forcing ${candidateIDs.length} candidate(s)...`, "info");

    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: "MAIN",
      func: (ids) => {
        if (typeof window.admiral === 'function') {
          window.admiral('targeting', 'force', { candidateIDs: ids });
          return { success: true };
        }
        return { success: false, reason: "window.admiral function not found on page." };
      },
      args: [candidateIDs]
    }, (results) => {
      if (chrome.runtime.lastError) {
        updateStatus(`Execution Error: ${chrome.runtime.lastError.message}`, "error");
        return;
      }

      const res = results?.[0]?.result;
      if (res?.success) {
        updateStatus(`Forced candidateIDs: ${candidateIDs.join(', ')}`, "success");
        setTimeout(() => updateStatus(""), 3500);
      } else {
        updateStatus(res?.reason || "Failed to force candidate.", "warning");
      }
    });
  });
};