import { PermissionsBitField, type PermissionResolvable } from 'discord.js';

export function missingPermissions(
  granted: PermissionsBitField | Readonly<PermissionsBitField> | null | undefined,
  required: readonly PermissionResolvable[],
): string[] {
  if (!required.length) return [];
  if (!granted) return new PermissionsBitField(required).toArray();
  return granted.missing(required);
}

export interface HierarchyMember {
  id: string;
  highestRolePosition: number;
  isOwner: boolean;
}

export type ModerationCheck = 'ok' | 'self' | 'target-owner' | 'actor-hierarchy' | 'bot-hierarchy' | 'bot-self';

export function checkModerationHierarchy(
  actor: HierarchyMember,
  target: HierarchyMember,
  bot: HierarchyMember,
): ModerationCheck {
  if (actor.id === target.id) return 'self';
  if (target.id === bot.id) return 'bot-self';
  if (target.isOwner) return 'target-owner';
  if (!actor.isOwner && actor.highestRolePosition <= target.highestRolePosition) return 'actor-hierarchy';
  if (bot.highestRolePosition <= target.highestRolePosition) return 'bot-hierarchy';
  return 'ok';
}

export function formatPermission(permission: string): string {
  return permission.replace(/([a-z])([A-Z])/g, '$1 $2');
}
