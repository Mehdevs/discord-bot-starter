import { MessageFlags, PermissionFlagsBits, PermissionsBitField, SlashCommandBuilder, type Interaction } from 'discord.js';
import { describe, expect, it, vi } from 'vitest';
import { createInteractionHandler } from '../src/core/interactions.js';
import { buildRegistry } from '../src/core/loader.js';
import type { BotModule, CommandContext, SlashCommand } from '../src/core/types.js';
import { GUILD_ID, OWNER_ID, testContext, USER_ID } from './helpers.js';

type Fake = Record<string, unknown> & { reply: ReturnType<typeof vi.fn>; followUp: ReturnType<typeof vi.fn> };

function fakeInteraction(kind: 'chat' | 'button' | 'autocomplete', overrides: Record<string, unknown> = {}): Fake {
  const interaction: Fake = {
    commandName: 'demo',
    customId: 'demo:press:42',
    guildId: GUILD_ID,
    locale: 'en-US',
    user: { id: USER_ID },
    memberPermissions: new PermissionsBitField([PermissionFlagsBits.SendMessages]),
    appPermissions: new PermissionsBitField([PermissionFlagsBits.Administrator]),
    replied: false,
    deferred: false,
    reply: vi.fn(async () => {
      interaction.replied = true;
    }),
    followUp: vi.fn(async () => undefined),
    respond: vi.fn(async () => undefined),
    isAutocomplete: () => kind === 'autocomplete',
    isRepliable: () => kind !== 'autocomplete',
    inCachedGuild: () => true,
    isChatInputCommand: () => kind === 'chat',
    isButton: () => kind === 'button',
    isStringSelectMenu: () => false,
    isModalSubmit: () => false,
    ...overrides,
  };
  return interaction;
}

function setup(command: Partial<SlashCommand> = {}, now?: () => number) {
  const execute = vi.fn<SlashCommand['execute']>(async () => undefined);
  const autocomplete = vi.fn<NonNullable<SlashCommand['autocomplete']>>(async () => undefined);
  const press = vi.fn(async () => undefined);
  const module: BotModule = {
    name: 'polls',
    commands: [{ data: new SlashCommandBuilder().setName('demo').setDescription('demo'), execute, autocomplete, ...command }],
    components: [{ id: 'demo:press', execute: press }],
  };
  const registry = buildRegistry([module]);
  const ctx = testContext(registry, now);
  const handle = createInteractionHandler(registry, ctx);
  const run = (i: Fake) => handle(i as unknown as Interaction);
  return { ctx, run, execute, autocomplete, press };
}

const content = (i: Fake) => (i.reply.mock.calls[0]?.[0] as { content: string; flags: number }) ?? undefined;

describe('interaction router', () => {
  it('runs the command with a guild-aware context', async () => {
    const { run, execute, ctx } = setup();
    ctx.settings.update(GUILD_ID, { locale: 'fr' });
    await run(fakeInteraction('chat'));
    expect(execute).toHaveBeenCalledOnce();
    const cctx = execute.mock.calls[0]?.[1] as CommandContext;
    expect(cctx.locale).toBe('fr');
    expect(cctx.t('common.done')).toBe('✅ Terminé.');
  });

  it('refuses commands outside of guilds', async () => {
    const { run, execute } = setup();
    const interaction = fakeInteraction('chat', { inCachedGuild: () => false });
    await run(interaction);
    expect(execute).not.toHaveBeenCalled();
    expect(content(interaction)?.flags).toBe(MessageFlags.Ephemeral);
  });

  it('blocks commands of a module disabled for the guild', async () => {
    const { run, execute, ctx } = setup();
    ctx.settings.update(GUILD_ID, { modules: { polls: false } });
    const interaction = fakeInteraction('chat');
    await run(interaction);
    expect(execute).not.toHaveBeenCalled();
    expect(content(interaction)?.content).toContain('**polls**');
  });

  it('checks member permissions', async () => {
    const { run, execute } = setup({ userPermissions: [PermissionFlagsBits.BanMembers] });
    const interaction = fakeInteraction('chat');
    await run(interaction);
    expect(execute).not.toHaveBeenCalled();
    expect(content(interaction)?.content).toContain('Ban Members');
  });

  it('checks bot permissions', async () => {
    const { run, execute } = setup({ botPermissions: [PermissionFlagsBits.ManageRoles] });
    const interaction = fakeInteraction('chat', { appPermissions: new PermissionsBitField([PermissionFlagsBits.SendMessages]) });
    await run(interaction);
    expect(execute).not.toHaveBeenCalled();
    expect(content(interaction)?.content).toContain('Manage Roles');
  });

  it('enforces owner-only commands', async () => {
    const { run, execute } = setup({ ownerOnly: true });
    await run(fakeInteraction('chat'));
    expect(execute).not.toHaveBeenCalled();
    await run(fakeInteraction('chat', { user: { id: OWNER_ID } }));
    expect(execute).toHaveBeenCalledOnce();
  });

  it('applies cooldowns per user, with an owner bypass', async () => {
    let now = 0;
    const { run, execute } = setup({ cooldown: 10 }, () => now);
    await run(fakeInteraction('chat'));
    const blocked = fakeInteraction('chat');
    await run(blocked);
    expect(execute).toHaveBeenCalledTimes(1);
    expect(content(blocked)?.content).toContain('10s');
    await run(fakeInteraction('chat', { user: { id: OWNER_ID } }));
    await run(fakeInteraction('chat', { user: { id: OWNER_ID } }));
    expect(execute).toHaveBeenCalledTimes(3);
    now = 10_000;
    await run(fakeInteraction('chat'));
    expect(execute).toHaveBeenCalledTimes(4);
  });

  it('logs failures and answers with a follow-up when already deferred', async () => {
    const { run, ctx } = setup({
      execute: async (interaction) => {
        (interaction as unknown as Fake).deferred = true;
        throw new Error('kaboom');
      },
    });
    const interaction = fakeInteraction('chat');
    await run(interaction);
    expect(ctx.logger.error).toHaveBeenCalledOnce();
    expect(interaction.reply).not.toHaveBeenCalled();
    expect(interaction.followUp).toHaveBeenCalledWith(expect.objectContaining({ flags: MessageFlags.Ephemeral }));
  });

  it('routes buttons to component handlers with parsed arguments', async () => {
    const { run, press } = setup();
    await run(fakeInteraction('button'));
    expect(press).toHaveBeenCalledWith(expect.anything(), expect.anything(), ['42']);
  });

  it('ignores unknown component ids', async () => {
    const { run, press } = setup();
    const interaction = fakeInteraction('button', { customId: 'other:thing' });
    await run(interaction);
    expect(press).not.toHaveBeenCalled();
    expect(interaction.reply).not.toHaveBeenCalled();
  });

  it('dispatches autocomplete and returns no choices when the module is off', async () => {
    const { run, autocomplete, ctx } = setup();
    await run(fakeInteraction('autocomplete'));
    expect(autocomplete).toHaveBeenCalledOnce();
    ctx.settings.update(GUILD_ID, { modules: { polls: false } });
    const disabled = fakeInteraction('autocomplete');
    await run(disabled);
    expect(autocomplete).toHaveBeenCalledOnce();
    expect(disabled.respond).toHaveBeenCalledWith([]);
  });
});
