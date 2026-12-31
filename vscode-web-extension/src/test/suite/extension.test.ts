import * as vscode from 'vscode';

suite('HeavenzFire web extension', () => {
  test('activates in the browser host and inspects a virtual workspace through workspace.fs', async () => {
    const commands = await vscode.commands.getCommands(true);
    if (!commands.includes('heavenzfireWeb.inspectWorkspace')) {
      throw new Error('browser_command_not_registered');
    }

    const result = await vscode.commands.executeCommand<{
      entryCount: number;
      visibleCount: number;
      fingerprint: string;
    }>('heavenzfireWeb.inspectWorkspace');

    if (!result || !Number.isInteger(result.entryCount) ||
        !Number.isInteger(result.visibleCount) || !/^[a-f0-9]{64}$/.test(result.fingerprint)) {
      throw new Error('browser_workspace_summary_invalid');
    }
    if (result.entryCount < 1) throw new Error('test_workspace_fixture_not_visible');
    if (result.visibleCount > result.entryCount) throw new Error('visible_entry_count_exceeds_total');
  });
});
