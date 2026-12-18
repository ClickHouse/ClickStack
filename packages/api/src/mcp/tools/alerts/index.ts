import type { ToolDefinition, ToolRegistrar } from '@/mcp/tools/types';

import { registerDeleteAlert } from './deleteAlert';
import { registerDeleteWebhook } from './deleteWebhook';
import { registerGetAlert } from './getAlert';
import { registerGetWebhook } from './getWebhook';
import { registerSaveAlert } from './saveAlert';
import { registerSaveWebhook } from './saveWebhook';
import { registerSilenceAlert, registerUnsilenceAlert } from './silenceAlert';

const alertsTools: ToolDefinition = (registrar: ToolRegistrar) => {
  registerGetAlert(registrar);
  registerGetWebhook(registrar);
  registerSaveWebhook(registrar);
  registerDeleteWebhook(registrar);
  registerSaveAlert(registrar);
  registerDeleteAlert(registrar);
  registerSilenceAlert(registrar);
  registerUnsilenceAlert(registrar);
};

export default alertsTools;
