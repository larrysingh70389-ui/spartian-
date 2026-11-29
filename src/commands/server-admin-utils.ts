import {
  PermissionFlagsBits,
  type GuildMember,
  type Role,
  type ChatInputCommandInteraction
} from 'discord.js';

export async function requireManageGuild(interaction: ChatInputCommandInteraction): Promise<boolean> {
  if (!interaction.inGuild() || !interaction.guild) {
    await interaction.reply({
      content: 'This command can only be used in a server.',
      ephemeral: true
    });
    return false;
  }
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
    await interaction.reply({
      content: 'You need Manage Server permission to configure this feature.',
      ephemeral: true
    });
    return false;
  }
  return true;
}

export async function requireRoleManagement(
  interaction: ChatInputCommandInteraction
): Promise<boolean> {
  if (!await requireManageGuild(interaction)) return false;
  if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageRoles)) {
    await interaction.reply({
      content: 'You also need Manage Roles permission for this role configuration.',
      ephemeral: true
    });
    return false;
  }
  const botMember = interaction.guild!.members.me ?? await interaction.guild!.members.fetchMe();
  if (!botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
    await interaction.reply({
      content: 'SPARTIAN needs Manage Roles permission to apply these roles.',
      ephemeral: true
    });
    return false;
  }
  return true;
}

export function roleIsConfigurable(
  role: Role,
  administrator: GuildMember,
  guildId: string,
  guildOwnerId: string
): boolean {
  if (role.id === guildId || role.managed || !role.editable) return false;
  return administrator.id === guildOwnerId
    || role.comparePositionTo(administrator.roles.highest) < 0;
}
