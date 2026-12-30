const search = new URLSearchParams(globalThis.location?.search);

export const nodes = search.get('renderer') === 'webgpu' ? await import('./nodes/index.js') : null;
