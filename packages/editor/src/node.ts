export { decodeReportHeader, encodeReportHeader, reportHeaderStart } from './report-codec.js';
export { type ReportResourcePorts, ReportResources } from './report-resources.js';
export { ResourceAccess, type ResourceParser } from './resource-access.js';
export { type EditorPorts, EditorRuntime } from './runtime.js';

export const risWriterEntry = new URL('./ris-writer-entry.js', import.meta.url);
const typstCompiler = new URL(
  `./native/scholoom-typst${process.platform === 'win32' ? '.exe' : ''}`,
  import.meta.url,
);
export const typstCompilerEntry = new URL(
  typstCompiler.href.replace('/app.asar/', '/app.asar.unpacked/'),
);
export { decodeRisWriterResult } from './bibliography-data.js';
