import { PermissionFlagsBits, PermissionsBitField } from 'discord.js';
import { describe, expect, it } from 'vitest';
import { checkModerationHierarchy, formatPermission, missingPermissions, type HierarchyMember } from '../src/core/permissions.js';
import { checkSelfAssignableRole } from '../src/modules/roles/safety.js';

const member = (id: string, position: number, isOwner = false): HierarchyMember => ({ id, highestRolePosition: position, isOwner });

describe('missingPermissions', () => {
  it('returns nothing when no permission is required', () => {
    expect(missingPermissions(null, [])).toEqual([]);
  });

  it('lists the missing flags', () => {
    const granted = new PermissionsBitField([PermissionFlagsBits.KickMembers]);
    expect(missingPermissions(granted, [PermissionFlagsBits.KickMembers, PermissionFlagsBits.BanMembers])).toEqual(['BanMembers']);
  });

  it('treats Administrator as having everything', () => {
    const granted = new PermissionsBitField([PermissionFlagsBits.Administrator]);
    expect(missingPermissions(granted, [PermissionFlagsBits.BanMembers])).toEqual([]);
  });

  it('reports everything when permissions are unknown', () => {
    expect(missingPermissions(null, [PermissionFlagsBits.ManageGuild])).toEqual(['ManageGuild']);
  });

  it('formats flag names for humans', () => {
    expect(formatPermission('ManageMessages')).toBe('Manage Messages');
  });
});

describe('checkModerationHierarchy', () => {
  const bot = member('bot', 10);

  it.each([
    ['self', member('a', 5), member('a', 5)],
    ['bot-self', member('a', 5), member('bot', 10)],
    ['target-owner', member('a', 9), member('b', 1, true)],
    ['actor-hierarchy', member('a', 5), member('b', 5)],
    ['bot-hierarchy', member('a', 20, true), member('b', 15)],
    ['ok', member('a', 8), member('b', 3)],
  ] as const)('returns %s', (expected, actor, target) => {
    expect(checkModerationHierarchy(actor, target, bot)).toBe(expected);
  });

  it('lets the owner bypass role hierarchy but not the bot limit', () => {
    expect(checkModerationHierarchy(member('o', 0, true), member('b', 5), bot)).toBe('ok');
  });
});

describe('checkSelfAssignableRole', () => {
  const role = (overrides: Partial<{ id: string; position: number; managed: boolean; permissions: bigint[] }> = {}) => ({
    id: overrides.id ?? 'r1',
    position: overrides.position ?? 1,
    managed: overrides.managed ?? false,
    permissions: new PermissionsBitField(overrides.permissions ?? []),
  });

  it('accepts a plain cosmetic role below the bot', () => {
    expect(checkSelfAssignableRole(role(), 'guild', 5)).toBe('ok');
  });

  it('rejects @everyone, managed, too high and dangerous roles', () => {
    expect(checkSelfAssignableRole(role({ id: 'guild' }), 'guild', 5)).toBe('everyone');
    expect(checkSelfAssignableRole(role({ managed: true }), 'guild', 5)).toBe('managed');
    expect(checkSelfAssignableRole(role({ position: 5 }), 'guild', 5)).toBe('above-bot');
    expect(checkSelfAssignableRole(role({ permissions: [PermissionFlagsBits.Administrator] }), 'guild', 5)).toBe('dangerous');
    expect(checkSelfAssignableRole(role({ permissions: [PermissionFlagsBits.BanMembers] }), 'guild', 5)).toBe('dangerous');
  });
});
