import { ProviderRouter } from '../sophia-lilith-lovelace/src/provider-router.mjs';
import { LedgerAdapter } from '../sophia-lilith-lovelace/src/ledger-adapter.mjs';
import { PersonaCoordinator } from '../sophia-lilith-lovelace/src/persona-coordinator.mjs';
import { createServiceWorkerCore } from './src/service-worker-core.mjs';

const router = new ProviderRouter();
const ledger = new LedgerAdapter();
const persona = new PersonaCoordinator();
const core = createServiceWorkerCore({
  router, ledger, persona, extensionId: chrome.runtime.id
});

chrome.runtime.onConnect.addListener(port => core.connect(port, port.sender));
chrome.action.onClicked.addListener(() => {
  void chrome.sidePanel.open({ windowId: chrome.windows.WINDOW_ID_CURRENT });
});
