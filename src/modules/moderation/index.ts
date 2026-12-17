import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildMember,
  type SlashCommandStringOption,
  type SlashCommandUserOption,
} from 'discord.js';
import { COLORS, embed, truncate } from '../../core/discord.js';
import { formatDuration, parseDuration } from '../../core/duration.js';
import { checkModerationHierarchy } from '../../core/permissions.js';
import { defineModule, type CommandContext, type SlashCommand } from '../../core/types.js';
import { repo } from '../../db/repository.js';
import { localize, type MessageKey } from '../../i18n/index.js';
import { CaseRepository } from './cases.js';
import { caseEmbed, notifyUser, recordCase, toHierarchy } from './service.js';

const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;

function reasonOf(interaction: ChatInputCommandInteraction<'cached'>): string | null {
  return interaction.options.getString('reason');
}

async function ensureCanModerate(
  interaction: ChatInputCommandInteraction<'cached'>,
  target: GuildMember | null,
  ctx: CommandContext,
): Promise<boolean> {
  if (!target) return true;
  const check = checkModerationHierarchy(
    toHierarchy(interaction.member),
    toHierarchy(target),
    toHierarchy(interaction.guild.members.me as GuildMember),
  );
  if (check === 'ok') return true;
  await interaction.reply({ content: ctx.t(`mod.check.${check}` as MessageKey), flags: MessageFlags.Ephemeral });
  return false;
}

const userOption = (key: MessageKey = 'opt.user') => (o: SlashCommandUserOption) =>
  localize(o.setName('user'), key).setRequired(true);
const reasonOption = (o: SlashCommandStringOption) =>
  localize(o.setName('reason'), 'opt.reason').setMaxLength(400);

const ban: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('ban'), 'cmd.ban')
    .addUserOption(userOption())
    .addStringOption(reasonOption)
    .addIntegerOption((o) => localize(o.setName('delete_days'), 'opt.deleteDays').setMinValue(0).setMaxValue(7)),
  userPermissions: [PermissionFlagsBits.BanMembers],
  botPermissions: [PermissionFlagsBits.BanMembers],
  async execute(interaction, ctx) {
    const user = interaction.options.getUser('user', true);
    const target = interaction.options.getMember('user');
    if (!(await ensureCanModerate(interaction, target, ctx))) return;
    const reason = reasonOf(interaction);
    await notifyUser(user, interaction.guild, ctx, 'ban', reason);
    await interaction.guild.members.ban(user, {
      reason: truncate(`${interaction.user.tag}: ${reason ?? '-'}`, 512),
      deleteMessageSeconds: (interaction.options.getInteger('delete_days') ?? 0) * 86_400,
    });
    const modCase = await recordCase(interaction.guild, ctx, user, { moderatorId: interaction.user.id, action: 'ban', reason });
    await interaction.reply({ embeds: [caseEmbed(modCase, user, ctx)] });
  },
};

const unban: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('unban'), 'cmd.unban')
    .addStringOption((o) => localize(o.setName('user_id'), 'opt.userId').setRequired(true).setMinLength(17).setMaxLength(20))
    .addStringOption(reasonOption),
  userPermissions: [PermissionFlagsBits.BanMembers],
  botPermissions: [PermissionFlagsBits.BanMembers],
  async execute(interaction, ctx) {
    const userId = interaction.options.getString('user_id', true);
    const reason = reasonOf(interaction);
    const user = await interaction.guild.members.unban(userId, reason ?? undefined).catch(() => null);
    if (!user) {
      await interaction.reply({ content: ctx.t('mod.notBanned'), flags: MessageFlags.Ephemeral });
      return;
    }
    const modCase = await recordCase(interaction.guild, ctx, user, { moderatorId: interaction.user.id, action: 'unban', reason });
    await interaction.reply({ embeds: [caseEmbed(modCase, user, ctx)] });
  },
};

const kick: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('kick'), 'cmd.kick').addUserOption(userOption()).addStringOption(reasonOption),
  userPermissions: [PermissionFlagsBits.KickMembers],
  botPermissions: [PermissionFlagsBits.KickMembers],
  async execute(interaction, ctx) {
    const target = interaction.options.getMember('user');
    if (!target) {
      await interaction.reply({ content: ctx.t('mod.notMember'), flags: MessageFlags.Ephemeral });
      return;
    }
    if (!(await ensureCanModerate(interaction, target, ctx))) return;
    const reason = reasonOf(interaction);
    await notifyUser(target.user, interaction.guild, ctx, 'kick', reason);
    await target.kick(truncate(`${interaction.user.tag}: ${reason ?? '-'}`, 512));
    const modCase = await recordCase(interaction.guild, ctx, target.user, { moderatorId: interaction.user.id, action: 'kick', reason });
    await interaction.reply({ embeds: [caseEmbed(modCase, target.user, ctx)] });
  },
};

const timeout: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('timeout'), 'cmd.timeout')
    .addUserOption(userOption())
    .addStringOption((o) => localize(o.setName('duration'), 'opt.duration').setRequired(true).setMaxLength(20))
    .addStringOption(reasonOption),
  userPermissions: [PermissionFlagsBits.ModerateMembers],
  botPermissions: [PermissionFlagsBits.ModerateMembers],
  async execute(interaction, ctx) {
    const target = interaction.options.getMember('user');
    if (!target) {
      await interaction.reply({ content: ctx.t('mod.notMember'), flags: MessageFlags.Ephemeral });
      return;
    }
    if (!(await ensureCanModerate(interaction, target, ctx))) return;
    const raw = interaction.options.getString('duration', true);
    const isRemoval = ['0', 'off', 'none'].includes(raw.trim().toLowerCase());
    const durationMs = isRemoval ? null : parseDuration(raw);
    if (!isRemoval && (!durationMs || durationMs > MAX_TIMEOUT_MS)) {
      await interaction.reply({ content: ctx.t('mod.invalidDuration', { max: '28d' }), flags: MessageFlags.Ephemeral });
      return;
    }
    const reason = reasonOf(interaction);
    await target.timeout(durationMs, truncate(`${interaction.user.tag}: ${reason ?? '-'}`, 512));
    const action = isRemoval ? 'untimeout' : 'timeout';
    if (!isRemoval) await notifyUser(target.user, interaction.guild, ctx, action, reason);
    const modCase = await recordCase(interaction.guild, ctx, target.user, {
      moderatorId: interaction.user.id,
      action,
      reason,
      durationMs,
    });
    await interaction.reply({ embeds: [caseEmbed(modCase, target.user, ctx)] });
  },
};

const warn: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('warn'), 'cmd.warn')
    .addUserOption(userOption())
    .addStringOption((o) => reasonOption(o).setRequired(true)),
  userPermissions: [PermissionFlagsBits.ModerateMembers],
  async execute(interaction, ctx) {
    const user = interaction.options.getUser('user', true);
    if (!(await ensureCanModerate(interaction, interaction.options.getMember('user'), ctx))) return;
    const reason = reasonOf(interaction);
    await notifyUser(user, interaction.guild, ctx, 'warn', reason);
    const modCase = await recordCase(interaction.guild, ctx, user, { moderatorId: interaction.user.id, action: 'warn', reason });
    const total = repo(ctx.db, CaseRepository).activeWarnings(interaction.guildId, user.id);
    await interaction.reply({ content: ctx.t('mod.warnCount', { user: user.toString(), count: total }), embeds: [caseEmbed(modCase, user, ctx)] });
  },
};

const warnings: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('warnings'), 'cmd.warnings')
    .addSubcommand((s) => localize(s.setName('list'), 'cmd.warnings.list').addUserOption(userOption()))
    .addSubcommand((s) =>
      localize(s.setName('remove'), 'cmd.warnings.remove').addIntegerOption((o) =>
        localize(o.setName('case'), 'opt.caseId').setRequired(true).setMinValue(1),
      ),
    ),
  userPermissions: [PermissionFlagsBits.ModerateMembers],
  async execute(interaction, ctx) {
    const cases = repo(ctx.db, CaseRepository);
    if (interaction.options.getSubcommand() === 'remove') {
      const id = interaction.options.getInteger('case', true);
      const removed = cases.deactivate(interaction.guildId, id);
      await interaction.reply({
        content: ctx.t(removed ? 'mod.warnRemoved' : 'mod.caseNotFound', { id }),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const user = interaction.options.getUser('user', true);
    const history = cases.history(interaction.guildId, user.id);
    const lines = history.map((c) => {
      const duration = c.durationMs ? ` (${formatDuration(c.durationMs)})` : '';
      const line = `\`#${c.id}\` **${ctx.t(`mod.action.${c.action}`)}**${duration} — ${truncate(c.reason ?? ctx.t('mod.noReason'), 80)} • <t:${Math.floor(c.createdAt / 1000)}:R>`;
      return c.active ? line : `~~${line}~~`;
    });
    const result = embed(COLORS.info)
      .setTitle(ctx.t('mod.historyTitle', { user: user.username }))
      .setThumbnail(user.displayAvatarURL())
      .setDescription(lines.length ? truncate(lines.join('\n'), 4000) : ctx.t('mod.historyEmpty'))
      .setFooter({ text: ctx.t('mod.activeWarnings', { count: cases.activeWarnings(interaction.guildId, user.id) }) });
    await interaction.reply({ embeds: [result], flags: MessageFlags.Ephemeral });
  },
};

const purge: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('purge'), 'cmd.purge')
    .addIntegerOption((o) => localize(o.setName('amount'), 'opt.amount').setRequired(true).setMinValue(1).setMaxValue(100))
    .addUserOption((o) => localize(o.setName('user'), 'opt.purgeUser')),
  userPermissions: [PermissionFlagsBits.ManageMessages],
  botPermissions: [PermissionFlagsBits.ManageMessages, PermissionFlagsBits.ReadMessageHistory],
  cooldown: 10,
  async execute(interaction, ctx) {
    const channel = interaction.channel;
    if (!channel || !('bulkDelete' in channel)) {
      await interaction.reply({ content: ctx.t('mod.purgeUnsupported'), flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const amount = interaction.options.getInteger('amount', true);
    const user = interaction.options.getUser('user');
    const fetched = await channel.messages.fetch({ limit: 100 });
    const targets = [...fetched.filter((m) => !m.pinned && (!user || m.author.id === user.id)).values()].slice(0, amount);
    const deleted = await channel.bulkDelete(targets, true);
    await interaction.editReply(ctx.t('mod.purged', { count: deleted.size }));
  },
};

export default defineModule({
  name: 'moderation',
  commands: [ban, unban, kick, timeout, warn, warnings, purge],
});
