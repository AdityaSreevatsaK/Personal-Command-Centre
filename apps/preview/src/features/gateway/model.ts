// Synthetic in-memory adapter to the reviewed pure gateway domain. No production I/O.
import { apply, httpsUrl, type Command, type Failure, type State } from '../../../../api/src/modules/gateway/domain';
export type DemoModel = Readonly<{ state: State; nextId: number }>;
export type DemoResult = { ok: true; model: DemoModel } | { ok: false; code: Failure };
const owner = 'fixture-preview-owner';
export function demoDestination(value: unknown) {
  const safe = httpsUrl(value);
  // Reserved .invalid only. Nothing is opened or fetched, even for approved examples.
  return safe && /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.invalid$/i.test(safe.host) ? safe : null;
}
export function createDemoGateway(): DemoModel {
  return { nextId: 1, state: { ownerId: owner, directory: {
    categories: [
      { id: 'fixture-work', label: 'Workspace', order: 10, revision: 1 },
      { id: 'fixture-reading', label: 'Reading & media', order: 20, revision: 1 },
      { id: 'fixture-reference', label: 'Reference', order: 30, revision: 1 }
    ],
    links: [
      { id: 'fixture-board', categoryId: 'fixture-work', label: 'Project board', url: 'https://board.invalid/', order: 10, revision: 1 },
      { id: 'fixture-notes', categoryId: 'fixture-work', label: 'Notebook', url: 'https://notes.invalid/', order: 20, revision: 1 },
      { id: 'fixture-library', categoryId: 'fixture-reading', label: 'Reading library', url: 'https://library.invalid/', order: 10, revision: 1 },
      { id: 'fixture-guide', categoryId: 'fixture-reference', label: 'Reference guide', url: 'https://guide.invalid/', order: 10, revision: 1 }
    ]
  } } };
}
export function changeDemoGateway(model: DemoModel, command: Command): DemoResult {
  if ((command.kind === 'createLink' || command.kind === 'editLink') && !demoDestination(command.url)) return { ok: false, code: 'INVALID_INPUT' };
  const create = command.kind === 'createCategory' || command.kind === 'createLink';
  const result = apply(model.state, owner, command, create ? 'demo-' + model.nextId : undefined);
  if (!result.ok) return result;
  return { ok: true, model: { state: result.state, nextId: model.nextId + (create ? 1 : 0) } };
}
