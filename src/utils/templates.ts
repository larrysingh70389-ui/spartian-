export const MAX_TEMPLATE_NAME_LENGTH = 32;
export const MAX_TEMPLATE_CONTENT_LENGTH = 1800;

export function normalizeTemplateName(input: string): string {
  const name = input.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("Template name cannot be empty.");
  if (name.length > MAX_TEMPLATE_NAME_LENGTH) throw new Error("Template names must be 32 characters or fewer.");
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _-]*$/u.test(name)) {
    throw new Error("Use letters, numbers, spaces, hyphens or underscores in template names.");
  }
  return name;
}

export function validateTemplateContent(input: string): string {
  const content = input.trim();
  if (!content) throw new Error("Template content cannot be empty.");
  if (content.length > MAX_TEMPLATE_CONTENT_LENGTH) throw new Error("Template content must be 1,800 characters or fewer.");
  return content;
}
