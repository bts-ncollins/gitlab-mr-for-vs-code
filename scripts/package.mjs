import { createVSIX } from '@vscode/vsce';
await createVSIX({ packagePath: 'gitlab-mr-for-vscode-0.1.0.vsix', dependencies: false, allowMissingRepository: true });
