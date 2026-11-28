import { openReportInstallation } from '@scholoom/editor/node';
import { reportInstallationFile } from './host-settings.js';

export { protectedReportFile } from '@scholoom/editor/node';

export async function loadReportInstallation(directory: string) {
  const path = await reportInstallationFile(directory);
  return path ? openReportInstallation(path) : undefined;
}
