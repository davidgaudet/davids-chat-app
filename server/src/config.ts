/**
 * Runtime configuration, read once from environment variables.
 * Everything has a local-dev default so the app runs with zero setup.
 */
export const config = {
  port: Number(process.env.PORT ?? 3001),
} as const;
