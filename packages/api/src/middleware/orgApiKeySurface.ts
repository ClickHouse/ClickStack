import type { OrgApiKeySurface } from '@hyperdx/common-utils/dist/types';
import type { NextFunction, Request, Response } from 'express';

import { touchOrgApiKeyLastUsed } from '@/controllers/orgApiKey';
import { validateUserAccessKey } from '@/middleware/auth';
import { getCounter, getServerSpan } from '@/utils/instrumentation';

const surfaceDenied = getCounter('hyperdx.org_api_key.surface_denied', {
  description:
    'Requests refused because an org API key is limited to another surface.',
});

// Names the surface the key is limited to, as seen from the one it was denied
// on.
function deniedMessage(surface: OrgApiKeySurface): string {
  switch (surface) {
    case 'api':
      return 'This API key is limited to MCP';
    case 'mcp':
      return 'This API key is limited to the External API';
    default: {
      // A new surface must decide on its message rather than fall through to
      // `undefined`.
      const exhaustive: never = surface;
      return exhaustive;
    }
  }
}

/**
 * Refuses an org API key presented on a surface it is not allowed on. Personal
 * access keys and virtual users that are not org keys pass through unchanged.
 *
 * Runs after validateUserAccessKey, which is what loads req.user. An absent
 * allowedSurfaces list is unrestricted, including for keys created before the
 * field existed; a stored empty list denies every surface.
 */
function requireOrgKeySurface(surface: OrgApiKeySurface) {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = req.user;
    if (!user?.isVirtual || user.createdBy == null) {
      return next();
    }

    const allowed = user.allowedSurfaces;
    if (allowed == null || allowed.includes(surface)) {
      return next();
    }

    surfaceDenied.add(1, { surface });
    getServerSpan()?.setAttributes({
      'hyperdx.org_api_key.surface': surface,
      'hyperdx.org_api_key.surface_denied': true,
    });
    // 403, not 401: a 401 reads as a bad key and can start an MCP client's
    // OAuth flow.
    res.status(403).json({ message: deniedMessage(surface) });
  };
}

/**
 * Stamps an org key's last-used time. Runs after the surface check: a request
 * refused because the key is limited to another surface was not a successful
 * use, and bumping it makes the Team Settings column misleading.
 */
function recordOrgApiKeyUsage(
  req: Request,
  _res: Response,
  next: NextFunction,
) {
  const user = req.user;
  // Every virtual user, as before this chain existed; not narrowed to org keys.
  if (user?.isVirtual) {
    touchOrgApiKeyLastUsed(user);
  }
  next();
}

/**
 * The bearer-auth chain for an org-key surface: resolve the key, refuse it when
 * it is limited to another surface, then record the use. Both mounts build their
 * chain here so a new one cannot authenticate org keys without declaring which
 * surface it serves.
 */
export function orgKeyAuthChain(surface: OrgApiKeySurface) {
  return [
    validateUserAccessKey,
    requireOrgKeySurface(surface),
    recordOrgApiKeyUsage,
  ];
}
