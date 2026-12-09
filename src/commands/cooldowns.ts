import type { ChatInputCommandInteraction } from 'discord.js';

const cooldowns = new Map<string, number>();

export async function enforceCommandCooldown(
  interaction: ChatInputCommandInteraction,
  key: string,
  durationMs: number
): Promise<boolean> {
  const now = Date.now();
  for (const [entry, expiresAt] of cooldowns) {
    if (expiresAt <= now) cooldowns.delete(entry);
  }

  const cooldownKey = `${interaction.user.id}:${key}`;
  const expiresAt = cooldowns.get(cooldownKey);
  if (expiresAt && expiresAt > now) {
    const remaining = Math.ceil((expiresAt - now) / 1000);
    await interaction.reply({
      content: `Please wait ${remaining} second${remaining === 1 ? '' : 's'} before using this command again.`,
      ephemeral: true
    });
    return false;
  }

  cooldowns.set(cooldownKey, now + durationMs);
  return true;
}
