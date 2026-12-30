export interface NpmPackage { name: string; version: string; integrity: string }
export function npmFiles(pack: NpmPackage, paths: readonly string[], get?: (url: string) => Promise<Response>): Promise<Map<string, Uint8Array>>;
