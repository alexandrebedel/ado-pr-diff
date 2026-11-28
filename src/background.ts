import { isCacheMessage, parseCacheRequest } from './cache/protocol';
import { handleCache, maintainOnStartup } from './cache/store';

const ORIGIN = 'https://dev.azure.com';

function fromAzure(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id) return false;
  if (sender.origin) return sender.origin === ORIGIN;
  try {
    return !!sender.url && new URL(sender.url).origin === ORIGIN;
  } catch {
    return false;
  }
}

chrome.runtime.onStartup.addListener(() => void maintainOnStartup());
chrome.runtime.onInstalled.addListener(() => void maintainOnStartup());

chrome.runtime.onMessage.addListener((message: { type?: string } | null, sender, sendResponse) => {
  if (message?.type === 'ado-pr-diff:load' && sender.tab?.id !== undefined && fromAzure(sender)) {
    chrome.scripting
      .executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId ?? 0] }, files: ['content.js'], injectImmediately: true })
      .then(
        () => sendResponse(true),
        () => sendResponse(false),
      );
    return true;
  }
  if (isCacheMessage(message)) {
    const request = fromAzure(sender) ? parseCacheRequest(message) : null;
    if (!request || sender.tab?.incognito) {
      sendResponse(null);
      return undefined;
    }
    handleCache(request).then(
      (value) => sendResponse(value ?? null),
      () => sendResponse(null),
    );
    return true;
  }
  if (__DEV__ && message?.type === 'ado-pr-diff:reload') chrome.runtime.reload();
  return undefined;
});
