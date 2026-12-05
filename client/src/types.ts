// Types shared by several features. They match the API in specs/api.md.

export type User = {
  id: number;
  username: string;
  displayName: string;
  role: 'customer' | 'admin';
};
