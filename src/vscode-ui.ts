import * as vscode from 'vscode';
import type { WorkflowUi } from './workflow';

export function createNativeUi(context: vscode.ExtensionContext): WorkflowUi {
  const previews = new Map<string, string>();
  let sequence = 0;
  context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('gitlab-mr-preview', { provideTextDocumentContent: uri => previews.get(uri.toString()) ?? 'This preview has expired. Open a new review from the creation flow.' }));
  context.subscriptions.push(vscode.workspace.onDidCloseTextDocument(document => { if (document.uri.scheme === 'gitlab-mr-preview') previews.delete(document.uri.toString()); }));
  context.subscriptions.push({ dispose: () => previews.clear() });
  return {
  async pick(title, choices) { return (await vscode.window.showQuickPick(choices.map(choice => ({ ...choice })), { title, ignoreFocusOut: true, matchOnDescription: true }))?.value; },
  async input(title, value, maxLength = 255, allowEmpty = false) {
    return vscode.window.showInputBox({ title, value, ignoreFocusOut: true, validateInput: text => !allowEmpty && !text.trim() ? 'Enter a title.' : /[\r\n\0]/.test(text) || text.length > maxLength ? `Use a single line of at most ${maxLength} characters.` : undefined });
  },
  async description(value) {
    const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: value });
    await vscode.window.showTextDocument(document, { preview: false });
    const action = await vscode.window.showInformationMessage('Edit this Markdown document, then choose Use description. Saving a file is not required.', 'Use description', 'Cancel editing');
    if (action !== 'Use description') return undefined;
    if (document.isClosed) throw new Error('The description document was closed. Open it again to edit.');
    const text = document.getText();
    if (text.length > 100000 || text.includes('\0')) throw new Error('Use a description of at most 100,000 characters without null bytes.');
    return text;
  },
  async confirm(title, detail, action) { return await vscode.window.showWarningMessage(title, { modal: true, detail }, action) === action; },
  async preview(title, content) {
    const uri = vscode.Uri.from({ scheme: 'gitlab-mr-preview', path: `/${++sequence}-${title.replace(/[^a-z0-9-]/gi, '-')}.md` });
    while (previews.size >= 10) previews.delete(previews.keys().next().value!);
    previews.set(uri.toString(), content);
    const document = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(document, { preview: true });
  },
  async info(message, url) {
    const action = await vscode.window.showInformationMessage(url ? `${message} ${url}` : message, ...(url ? ['Open merge request'] : []));
    if (url && action === 'Open merge request') await vscode.env.openExternal(vscode.Uri.parse(url));
  },
  async error(message) { await vscode.window.showErrorMessage(message); },
  async progress(title, action) {
    return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title, cancellable: true }, async (_, token) => {
      const controller = new AbortController();
      const subscription = token.onCancellationRequested(() => controller.abort());
      if (token.isCancellationRequested) controller.abort();
      try { return await action(controller.signal); } finally { subscription.dispose(); }
    });
  },
  };
}
