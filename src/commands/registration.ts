function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, nested]) => [key, canonicalValue(nested)])
    );
  }
  return value;
}

function normalizeChoice(value: unknown): unknown {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
  const choice = value as Record<string, unknown>;
  return canonicalValue({
    name: choice.name,
    value: choice.value,
    ...(choice.name_localizations ? { name_localizations: choice.name_localizations } : {})
  });
}

function normalizeOptions(value: unknown): unknown[] {
  if (!Array.isArray(value)) return [];
  return value.map(option => {
    if (!option || typeof option !== 'object' || Array.isArray(option)) return option;
    const definition = option as Record<string, unknown>;
    const normalized: Record<string, unknown> = {
      name: definition.name,
      description: definition.description,
      type: definition.type
    };
    if (definition.required === true) normalized.required = true;
    if (definition.autocomplete === true) normalized.autocomplete = true;
    if (Array.isArray(definition.choices)) {
      normalized.choices = definition.choices.map(normalizeChoice);
    }
    if (Array.isArray(definition.channel_types) && definition.channel_types.length > 0) {
      normalized.channel_types = definition.channel_types;
    }
    for (const key of ['min_value', 'max_value', 'min_length', 'max_length']) {
      if (definition[key] !== null && definition[key] !== undefined) normalized[key] = definition[key];
    }
    if (definition.name_localizations) normalized.name_localizations = definition.name_localizations;
    if (definition.description_localizations) normalized.description_localizations = definition.description_localizations;

    const nestedOptions = normalizeOptions(definition.options);
    if (nestedOptions.length > 0) normalized.options = nestedOptions;
    return canonicalValue(normalized);
  });
}

function normalizeCommand(command: {
  name?: unknown;
  description?: unknown;
  type?: unknown;
  nsfw?: unknown;
  options?: unknown;
  default_member_permissions?: unknown;
}): unknown {
  return canonicalValue({
    name: command.name,
    description: command.description,
    type: command.type ?? 1,
    nsfw: command.nsfw ?? false,
    options: normalizeOptions(command.options),
    default_member_permissions: command.default_member_permissions ?? null
  });
}

export function commandsNeedUpdate(
  registered: Array<Record<string, unknown>>,
  desired: Array<{ name: string }>
): boolean {
  if (registered.length !== desired.length) return true;
  const registeredByName = new Map(registered.map(command => [command.name, command]));
  return desired.some(command => {
    const existing = registeredByName.get(command.name);
    if (!existing) return true;
    return JSON.stringify(normalizeCommand(existing)) !== JSON.stringify(normalizeCommand(command));
  });
}
