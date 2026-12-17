import {
  ChannelType,
  Events,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type Message,
} from 'discord.js';
import { guildContext } from '../../core/context.js';
import { COLORS, embed } from '../../core/discord.js';
import { formatDuration, parseDuration } from '../../core/duration.js';
import { defineEvent, defineModule, type SlashCommand } from '../../core/types.js';
import { localize } from '../../i18n/index.js';
import { recordCase } from '../moderation/service.js';
import { evaluateMessage, SpamTracker, type AutomodRule } from './rules.js';

const tracker = new SpamTracker();
let sweeper: NodeJS.Timeout | undefined;

const onMessage = defineEvent({
  name: Events.MessageCreate,
  async execute(ctx, message: Message) {
    if (!message.inGuild() || message.author.bot || message.webhookId) return;
    if (!ctx.settings.isEnabled(message.guildId, 'automod')) return;
    const member = message.member;
    const cctx = guildContext(ctx, message.guild);
    const config = cctx.config.automod;

    const allowedInvites = [message.guild.vanityURLCode, ...message.guild.invites.cache.keys()].filter(
      (code): code is string => Boolean(code),
    );
    const violation = evaluateMessage(
      {
        guildId: message.guildId,
        channelId: message.channelId,
        authorId: message.author.id,
        content: message.content,
        roleIds: member ? [...member.roles.cache.keys()] : [],
        privileged: member?.permissions.has(PermissionFlagsBits.ManageMessages) ?? false,
      },
      config,
      tracker,
      allowedInvites,
    );
    if (!violation) return;

    ctx.logger.info({ guildId: message.guildId, userId: message.author.id, rule: violation.rule }, 'Automod violation');
    await message.delete().catch(() => undefined);

    const reason = cctx.t(`automod.reason.${violation.rule}`);
    if (config.action !== 'delete') {
      if (config.action === 'timeout' && member?.moderatable) {
        await member.timeout(config.timeoutSeconds * 1000, `Automod: ${reason}`).catch(() => undefined);
      }
      await recordCase(message.guild, cctx, message.author, {
        moderatorId: message.client.user.id,
        action: config.action === 'timeout' ? 'timeout' : 'automod',
        reason: `Automod: ${reason}`,
        durationMs: config.action === 'timeout' ? config.timeoutSeconds * 1000 : null,
      });
    }

    const notice = await message.channel
      .send(cctx.t('automod.notice', { user: message.author.toString(), reason }))
      .catch(() => null);
    if (notice) setTimeout(() => void notice.delete().catch(() => undefined), 6_000).unref();
  },
});

const RULES: AutomodRule[] = ['spam', 'invites', 'caps'];

const automod: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('automod'), 'cmd.automod')
    .addSubcommand((s) => localize(s.setName('status'), 'cmd.automod.status'))
    .addSubcommand((s) =>
      localize(s.setName('rule'), 'cmd.automod.rule')
        .addStringOption((o) =>
          localize(o.setName('rule'), 'opt.rule')
            .setRequired(true)
            .addChoices(...RULES.map((r) => ({ name: r, value: r }))),
        )
        .addBooleanOption((o) => localize(o.setName('enabled'), 'opt.enabled').setRequired(true)),
    )
    .addSubcommand((s) =>
      localize(s.setName('action'), 'cmd.automod.action')
        .addStringOption((o) =>
          localize(o.setName('action'), 'opt.automodAction')
            .setRequired(true)
            .addChoices({ name: 'delete', value: 'delete' }, { name: 'warn', value: 'warn' }, { name: 'timeout', value: 'timeout' }),
        )
        .addStringOption((o) => localize(o.setName('duration'), 'opt.duration').setMaxLength(10)),
    )
    .addSubcommand((s) =>
      localize(s.setName('exempt-role'), 'cmd.automod.exemptRole').addRoleOption((o) =>
        localize(o.setName('role'), 'opt.role').setRequired(true),
      ),
    )
    .addSubcommand((s) =>
      localize(s.setName('exempt-channel'), 'cmd.automod.exemptChannel').addChannelOption((o) =>
        localize(o.setName('channel'), 'opt.channel').setRequired(true).addChannelTypes(ChannelType.GuildText),
      ),
    ),
  userPermissions: [PermissionFlagsBits.ManageGuild],
  async execute(interaction, ctx) {
    const { settings, t } = ctx;
    const guildId = interaction.guildId;
    const current = ctx.config.automod;
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    switch (interaction.options.getSubcommand()) {
      case 'rule': {
        const rule = interaction.options.getString('rule', true) as AutomodRule;
        const enabled = interaction.options.getBoolean('enabled', true);
        settings.update(guildId, { automod: { [rule]: { enabled } } });
        return reply(t('automod.ruleUpdated', { rule, state: t(enabled ? 'common.on' : 'common.off') }));
      }
      case 'action': {
        const action = interaction.options.getString('action', true) as 'delete' | 'warn' | 'timeout';
        const raw = interaction.options.getString('duration');
        const ms = raw ? parseDuration(raw) : null;
        if (raw && (!ms || ms > 2_419_200_000)) return reply(t('mod.invalidDuration', { max: '28d' }));
        settings.update(guildId, { automod: { action, ...(ms ? { timeoutSeconds: Math.round(ms / 1000) } : {}) } });
        return reply(t('automod.actionUpdated', { action }));
      }
      case 'exempt-role': {
        const role = interaction.options.getRole('role', true);
        const has = current.exemptRoleIds.includes(role.id);
        settings.update(guildId, {
          automod: { exemptRoleIds: has ? current.exemptRoleIds.filter((id) => id !== role.id) : [...current.exemptRoleIds, role.id] },
        });
        return reply(t(has ? 'automod.exemptRemoved' : 'automod.exemptAdded', { target: role.toString() }));
      }
      case 'exempt-channel': {
        const channel = interaction.options.getChannel('channel', true);
        const has = current.exemptChannelIds.includes(channel.id);
        settings.update(guildId, {
          automod: {
            exemptChannelIds: has ? current.exemptChannelIds.filter((id) => id !== channel.id) : [...current.exemptChannelIds, channel.id],
          },
        });
        return reply(t(has ? 'automod.exemptRemoved' : 'automod.exemptAdded', { target: `<#${channel.id}>` }));
      }
      default: {
        const state = (on: boolean) => (on ? '🟢' : '🔴');
        const view = embed(COLORS.info)
          .setTitle(t('automod.statusTitle'))
          .addFields(
            {
              name: t('automod.rules'),
              value: [
                `${state(current.spam.enabled)} spam — ${current.spam.maxMessages} / ${current.spam.intervalSeconds}s`,
                `${state(current.invites.enabled)} invites`,
                `${state(current.caps.enabled)} caps — > ${Math.round(current.caps.maxRatio * 100)}%`,
              ].join('\n'),
            },
            {
              name: t('automod.actionLabel'),
              value: current.action === 'timeout' ? `timeout (${formatDuration(current.timeoutSeconds * 1000)})` : current.action,
              inline: true,
            },
            {
              name: t('automod.exemptions'),
              value:
                [...current.exemptRoleIds.map((id) => `<@&${id}>`), ...current.exemptChannelIds.map((id) => `<#${id}>`)].join(' ') ||
                '—',
              inline: true,
            },
          );
        return interaction.reply({ embeds: [view], flags: MessageFlags.Ephemeral });
      }
    }
  },
};

export default defineModule({
  name: 'automod',
  commands: [automod],
  events: [onMessage],
  start() {
    sweeper = setInterval(() => tracker.sweep(120_000), 60_000);
    sweeper.unref();
  },
  stop() {
    clearInterval(sweeper);
  },
});
