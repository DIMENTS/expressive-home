import type { Plugin } from 'vite';

export function withLicence(text: string, name: string, licence: string): string;
export function licencesFile(): Plugin;
