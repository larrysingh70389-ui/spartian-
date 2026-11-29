const domainPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/u;

function parseList(value: string, label: string, maxItems: number, maxLength: number): string[] {
  if (value.trim().toLowerCase() === 'none') return [];
  const entries = value.split(',').map(entry => entry.trim()).filter(Boolean);
  if (entries.length === 0) throw new Error(`Enter one or more ${label}, or use "none" to clear the list.`);
  if (entries.length > maxItems) throw new Error(`The ${label} list cannot contain more than ${maxItems} entries.`);
  if (entries.some(entry => entry.length > maxLength)) {
    throw new Error(`Each ${label} entry must be ${maxLength} characters or fewer.`);
  }
  return [...new Set(entries.map(entry => entry.toLowerCase()))];
}

export function parseDomainList(value: string): string[] {
  const domains = parseList(value, 'domains', 50, 253);
  if (domains.some(domain => !domainPattern.test(domain))) {
    throw new Error('Use plain domain names only (for example: example.com); do not include a URL or path.');
  }
  return domains;
}

export function parseProhibitedWords(value: string): string[] {
  return parseList(value, 'words', 50, 64);
}
