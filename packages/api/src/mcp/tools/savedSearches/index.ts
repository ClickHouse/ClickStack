import type { ToolDefinition, ToolRegistrar } from '@/mcp/tools/types';

import { registerDeleteSavedSearch } from './deleteSavedSearch';
import { registerGetSavedSearch } from './getSavedSearch';
import { registerSaveSavedSearch } from './saveSavedSearch';

const savedSearchesTools: ToolDefinition = (registrar: ToolRegistrar) => {
  registerGetSavedSearch(registrar);
  registerSaveSavedSearch(registrar);
  registerDeleteSavedSearch(registrar);
};

export default savedSearchesTools;
