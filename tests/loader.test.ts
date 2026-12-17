import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { InteractionContextType, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { afterAll, describe, expect, it } from 'vitest';
import { MODULE_NAMES } from '../src/config/guild.js';
import { buildCommandPayload } from '../src/core/commandPayload.js';
import { buildRegistry, discoverModules, resolveComponent } from '../src/core/loader.js';
import type { BotModule, SlashCommand } from '../src/core/types.js';

const command = (name: string, extra: Partial<SlashCommand> = {}): SlashCommand => ({
  data: new SlashCommandBuilder().setName(name).setDescription(name),
  execute: async () => undefined,
  ...extra,
});

describe('discoverModules', () => {
  const temp = mkdtempSync(join(tmpdir(), 'dbs-modules-'));
  afterAll(() => rmSync(temp, { recursive: true, force: true }));

  it('loads every built-in module', async () => {
    const modules = await discoverModules();
    expect(modules.map((m) => m.name).sort()).toEqual(['core', ...MODULE_NAMES].sort());
    const registry = buildRegistry(modules);
    expect(registry.commands.size).toBeGreaterThanOrEqual(18);
    for (const cmd of registry.commands.values()) expect(() => cmd.data.toJSON()).not.toThrow();
  });

  it('rejects folders that do not export a module', async () => {
    mkdirSync(join(temp, 'broken'));
    writeFileSync(join(temp, 'broken', 'index.js'), 'export default 42;');
    await expect(discoverModules(temp)).rejects.toThrow(/broken/);
  });
});

describe('buildRegistry', () => {
  const core: BotModule = { name: 'core', commands: [command('ping')] };
  const polls: BotModule = {
    name: 'polls',
    commands: [command('poll')],
    components: [{ id: 'polls:vote', execute: async () => undefined }],
  };

  it('tags commands and components with their module', () => {
    const registry = buildRegistry([core, polls]);
    expect(registry.commands.get('poll')?.module).toBe('polls');
    expect(registry.components.get('polls:vote')?.module).toBe('polls');
  });

  it('skips globally disabled modules but never core', () => {
    const registry = buildRegistry([core, polls], ['polls', 'core']);
    expect([...registry.commands.keys()]).toEqual(['ping']);
  });

  it('throws on duplicate names', () => {
    expect(() => buildRegistry([core, core])).toThrow(/Duplicate module/);
    expect(() => buildRegistry([core, { name: 'roles', commands: [command('ping')] }])).toThrow(/Duplicate slash command/);
    expect(() =>
      buildRegistry([polls, { name: 'roles', components: [{ id: 'polls:vote', execute: async () => undefined }] }]),
    ).toThrow(/Duplicate component/);
  });

  it('resolves component ids by longest prefix', () => {
    const registry = buildRegistry([polls]);
    expect(resolveComponent(registry, 'polls:vote:3')?.args).toEqual(['3']);
    expect(resolveComponent(registry, 'polls:unknown')).toBeNull();
  });
});

describe('buildCommandPayload', () => {
  it('restricts commands to guilds and derives default member permissions', () => {
    const registry = buildRegistry([
      { name: 'moderation', commands: [command('ban', { userPermissions: [PermissionFlagsBits.BanMembers] }), command('open')] },
    ]);
    const [ban, open] = buildCommandPayload(registry);
    expect(ban?.contexts).toEqual([InteractionContextType.Guild]);
    expect(ban?.default_member_permissions).toBe(PermissionFlagsBits.BanMembers.toString());
    expect(open?.default_member_permissions).toBeUndefined();
  });
});
