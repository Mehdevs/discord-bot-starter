import { PermissionFlagsBits, type PermissionsBitField } from 'discord.js';

export const DANGEROUS_PERMISSIONS = [
  PermissionFlagsBits.Administrator,
  PermissionFlagsBits.ManageGuild,
  PermissionFlagsBits.ManageRoles,
  PermissionFlagsBits.ManageChannels,
  PermissionFlagsBits.ManageWebhooks,
  PermissionFlagsBits.BanMembers,
  PermissionFlagsBits.KickMembers,
  PermissionFlagsBits.ModerateMembers,
  PermissionFlagsBits.ManageMessages,
  PermissionFlagsBits.MentionEveryone,
];

export interface RoleLike {
  id: string;
  position: number;
  managed: boolean;
  permissions: Readonly<PermissionsBitField>;
}

export type RoleCheck = 'ok' | 'everyone' | 'managed' | 'above-bot' | 'dangerous';

export function checkSelfAssignableRole(role: RoleLike, guildId: string, botHighestPosition: number): RoleCheck {
  if (role.id === guildId) return 'everyone';
  if (role.managed) return 'managed';
  if (role.position >= botHighestPosition) return 'above-bot';
  if (DANGEROUS_PERMISSIONS.some((perm) => role.permissions.has(perm))) return 'dangerous';
  return 'ok';
}
