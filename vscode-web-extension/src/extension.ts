import * as vscode from 'vscode';

type WorkspaceSummary = {
  entryCount: number;
  visibleCount: number;
  fingerprint: string;
};

function summarizeInWorker(entries: [string, vscode.FileType][]): Promise<WorkspaceSummary> {
  const workerSource = `
    self.onmessage = async (event) => {
      const entries = Array.isArray(event.data) ? event.data : [];
      const names = entries.map((entry) => String(entry[0] || '')).sort();
      const bytes = new TextEncoder().encode(names.join('\\n'));
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const fingerprint = Array.from(new Uint8Array(digest), (value) =>
        value.toString(16).padStart(2, '0')
      ).join('');
      self.postMessage({
        entryCount: names.length,
        visibleCount: names.filter((name) => !name.startsWith('.')).length,
        fingerprint
      });
    };
  `;
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  const worker = new Worker(url);

  return new Promise((resolve, reject) => {
    const finish = (error?: Error, value?: WorkspaceSummary) => {
      globalThis.clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else if (value) resolve(value);
      else reject(new Error('worker_empty_result'));
    };
    const timer = globalThis.setTimeout(() => finish(new Error('workspace_worker_timeout')), 10000);
    worker.onmessage = (event: MessageEvent<WorkspaceSummary>) => {
      const value = event.data;
      if (!value || !Number.isInteger(value.entryCount) ||
          !Number.isInteger(value.visibleCount) || !/^[a-f0-9]{64}$/.test(value.fingerprint)) {
        finish(new Error('workspace_worker_invalid_result'));
        return;
      }
      finish(undefined, value);
    };
    worker.onerror = () => finish(new Error('workspace_worker_failed'));
    worker.postMessage(entries.map(([name]) => [name]));
  });
}

export function activate(context: vscode.ExtensionContext): void {
  const command = vscode.commands.registerCommand('heavenzfireWeb.inspectWorkspace', async () => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) throw new Error('workspace_folder_required');

    // Browser workspaces can be virtual; all file access stays behind workspace.fs.
    const entries = await vscode.workspace.fs.readDirectory(folder.uri);
    const summary = await summarizeInWorker(entries);
    void vscode.window.showInformationMessage(
      `HeavenzFire Web: ${summary.visibleCount} visible of ${summary.entryCount} workspace entries.`
    );
    return summary;
  });
  context.subscriptions.push(command);
}

export function deactivate(): void {}
