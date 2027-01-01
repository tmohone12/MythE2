/** Maximum file types in one world, including built-in types. */
export const MAX_WORLD_TYPES = 500;

/** Maximum world files (records) in one world. */
export const MAX_WORLD_FILES = 5000;

/**
 * HTTP body limit for world saves and story-package imports.
 * Sized so a 5,000-record package with lore text fits in one request.
 */
export const MAX_WORLD_REQUEST_BYTES = 32 * 1024 * 1024;
