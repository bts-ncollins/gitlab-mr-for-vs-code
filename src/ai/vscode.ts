import * as vscode from 'vscode';
import { generationPrompt } from './prompt';
import { parseContent, type AiProvider, type GenerationRequest, type ProviderStatus } from './types';

export class VscodeProvider implements AiProvider {
  readonly id = 'vscode';
  async discover(): Promise<ProviderStatus> {
    const models = await vscode.lm.selectChatModels();
    return { id: this.id, name: 'VS Code language models', installed: true, extension: 'visible-active', available: models.length > 0, authentication: 'unknown', reason: models.length ? 'Authorization and quota are checked when requesting the selected model.' : 'No registered language models. Configure a model provider or use a CLI provider.', models: models.map(model => ({ id: model.id, name: `${model.name} (${model.vendor})` })) };
  }
  async generate(request: GenerationRequest) {
    if (request.signal.aborted) throw new Error('Generation cancelled.');
    if (!request.model) throw new Error('Select a language model before generating.');
    const models = await vscode.lm.selectChatModels({ id: request.model });
    const model = models.find(candidate => candidate.id === request.model);
    if (!model) throw new Error('The selected language model is no longer available. Choose a model explicitly.');
    const source = new vscode.CancellationTokenSource();
    const abort = () => source.cancel();
    request.signal.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(abort, request.timeoutMs);
    try {
      if (request.signal.aborted) source.cancel();
      const messages = [vscode.LanguageModelChatMessage.User(generationPrompt(request.context))];
      const tokens = await model.countTokens(messages[0]!, source.token);
      if (source.token.isCancellationRequested) throw new Error('Generation cancelled or timed out.');
      if (tokens > model.maxInputTokens) throw new Error('The selected model cannot fit this context. Reduce the context limit and preview again.');
      // No tools are supplied and no tool calls are ever executed.
      const response = await model.sendRequest(messages, { justification: 'Generate the merge request content explicitly requested by the user.', tools: [] }, source.token);
      let text = '';
      for await (const chunk of response.text) {
        if (source.token.isCancellationRequested) throw new Error('Generation cancelled or timed out.');
        text += chunk;
        if (text.length > 110000) { source.cancel(); throw new Error('The model response exceeded the safety limit.'); }
      }
      if (source.token.isCancellationRequested) throw new Error('Generation cancelled or timed out.');
      return parseContent(text);
    } catch (error) {
      if (error instanceof vscode.LanguageModelError) throw new Error('The selected model refused the request or needs authorization/quota. Check that provider, or continue manually.');
      throw error;
    } finally { clearTimeout(timer); request.signal.removeEventListener('abort', abort); source.dispose(); }
  }
}
