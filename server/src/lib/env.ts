export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing env var ${name}. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

// For on/off settings: only the exact words true or false, so a typo can't silently mean false.
export function requireBoolean(name: string): boolean {
  const value = requireEnv(name);
  if (value !== 'true' && value !== 'false') {
    throw new Error(`Env var ${name} must be true or false.`);
  }
  return value === 'true';
}

// For counts like hours or days: a typo in .env should stop the server at startup,
// not cause a 500 on the first login.
export function requirePositiveNumber(name: string): number {
  const value = Number(requireEnv(name));
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Env var ${name} must be a positive number.`);
  }
  return value;
}
