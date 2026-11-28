import { randomUUID } from 'node:crypto';
import { Broker } from '@scholoom/broker';
import { ProcessAdmission } from '@scholoom/platform/node';
import { type CallArguments, type CallContext, OperationError } from '@scholoom/protocol/core';
import {
  type ResourceDescriptor,
  type ResourceEvidence,
  type ResourceInputs,
  type ResourceOutputs,
  resourceOperations,
  sameResourceRef,
} from '@scholoom/protocol/resources';
import { openReportInstallation } from './report-installation.js';
import { type ReportResourcePorts, ReportResources } from './report-resources.js';
import { ReportViews } from './report-views.js';

const operations = {
  'resources.report': resourceOperations['resources.report'],
  'resources.reportVersion': resourceOperations['resources.reportVersion'],
  'resources.reportOpen': resourceOperations['resources.reportOpen'],
  'resources.reportGet': resourceOperations['resources.reportGet'],
  'resources.reportRead': resourceOperations['resources.reportRead'],
  'resources.reportExchange': resourceOperations['resources.reportExchange'],
  'resources.reportStop': resourceOperations['resources.reportStop'],
} as const;
type Method = keyof typeof operations;
type Inputs = Pick<ResourceInputs, Method>;
type Outputs = Pick<ResourceOutputs, Method>;
export interface EditorReportConnection {
  call<A extends CallArguments<Inputs>>(...args: A): Promise<Outputs[A[0]]>;
  close(): void;
}

/** An instance and each returned connection belong to the trusted host's project authority. */
export async function createEditorReportService(options: {
  projectId: string;
  resources: ReportResourcePorts;
  original?(entry: ResourceEvidence): Promise<{ descriptor: ResourceDescriptor; content: string }>;
  installationFile?: string;
  processes?: ProcessAdmission;
}): Promise<{ connect(principalId: string): EditorReportConnection; close(): Promise<void> }> {
  const authorize = async (evidence: readonly ResourceEvidence[]) => {
    if (evidence.some(({ ref }) => ref.source !== 'project' || ref.projectId !== options.projectId))
      throw new OperationError('permissionDenied', '报告声明的来源不在此项目的授权范围。');
    await options.resources.authorize(evidence, 'read');
  };
  const resources = new ReportResources({
    ...options.resources,
    describe: (locator) => options.resources.describe(locator),
    read: (input) => options.resources.read(input),
    authorize,
  });
  const original = async (entry: ResourceEvidence) => {
    await authorize([entry]);
    if (!options.original) throw new OperationError('notFound', '宿主未提供报告原版。');
    const value = await options.original(entry);
    if (!sameResourceRef(value.descriptor.ref, entry.ref) || value.descriptor.basis !== entry.basis)
      throw new OperationError('contentChanged', '原版报告的依据已变化。');
    return value;
  };
  const installation = options.installationFile
    ? await openReportInstallation(options.installationFile)
    : undefined;
  const views = new ReportViews({
    admission: options.processes ?? new ProcessAdmission(),
    ...(installation ? { installation } : {}),
    authorization: (evidence) => () => authorize(evidence),
    freeze: async (entry) => {
      await authorize([entry]);
      const current = await options.resources.describe(entry.ref);
      if (current.basis === entry.basis) return resources.freeze(entry);
      const value = await original(entry);
      return resources.freezeHistorical(value.descriptor, value.content, 'read');
    },
  });
  try {
    await views.initialize();
  } catch (error) {
    await views.close();
    throw error;
  }
  const broker = new Broker<typeof operations, Inputs, Outputs>(operations);
  broker.register<Method>('editor', {
    'resources.report': async (entry, context) => {
      const snapshot = await resources.snapshot(entry);
      context.signal?.throwIfAborted();
      return snapshot;
    },
    'resources.reportVersion': async (entry, context) => {
      await authorize([entry]);
      const current = await options.resources.describe(entry.ref);
      if (current.basis === entry.basis) {
        const snapshot = await resources.snapshot(entry);
        context.signal?.throwIfAborted();
        return { state: 'available', snapshot };
      }
      const { descriptor, content } = await original(entry);
      const review = await resources.reviewHistorical(descriptor, content, 'read');
      context.signal?.throwIfAborted();
      return review.state === 'available'
        ? { state: 'available', snapshot: review.snapshot }
        : { state: 'unavailable', reason: review.reason };
    },
    'resources.reportOpen': (input, context) => views.open(input, context),
    'resources.reportGet': (input, context) => views.get(input, context),
    'resources.reportRead': (input, context) => views.read(input, context),
    'resources.reportExchange': (input, context) => views.exchange(input, context),
    'resources.reportStop': (input, context) => views.stopView(input, context),
  });
  const lifetime = new AbortController();
  return {
    connect(principalId: string): EditorReportConnection {
      const connectionId = randomUUID();
      views.connect(connectionId);
      const context: CallContext = {
        moduleId: 'product',
        role: 'product',
        principal: { kind: 'human', id: principalId },
        workbenchSource: { connectionId },
      };
      const connection = new AbortController();
      const scopedConsumer = broker.consumer<Method>(
        { ...context, signal: AbortSignal.any([lifetime.signal, connection.signal]) },
        Object.keys(operations) as Method[],
      );
      return {
        call: scopedConsumer.call,
        close() {
          connection.abort(new OperationError('unavailable', '报告连接已关闭。'));
          views.disconnect(connectionId);
        },
      };
    },
    close() {
      lifetime.abort(new OperationError('unavailable', '报告服务已关闭。'));
      return views.close();
    },
  };
}
