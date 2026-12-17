import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { commandContext } from '../../core/context.js';
import { COLORS, embed, fetchTextChannel } from '../../core/discord.js';
import { parseDuration } from '../../core/duration.js';
import { defineModule, type BotContext, type CommandContext, type ComponentHandler, type SlashCommand } from '../../core/types.js';
import { repo } from '../../db/repository.js';
import { localize } from '../../i18n/index.js';
import { drawWinners } from './draw.js';
import { GiveawayRepository, type Giveaway } from './repository.js';

const MAX_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
let timer: NodeJS.Timeout | undefined;

function giveawayEmbed(g: Giveaway, ctx: CommandContext, entries: number) {
  const ends = Math.floor(g.endsAt / 1000);
  const lines = [
    ctx.t('giveaways.hostedBy', { host: `<@${g.hostId}>` }),
    ctx.t('giveaways.winnerCount', { count: g.winnerCount }),
    ctx.t('giveaways.entries', { count: entries }),
    g.ended
      ? ctx.t('giveaways.winners', { winners: g.winners.map((id) => `<@${id}>`).join(', ') || ctx.t('giveaways.noWinners') })
      : ctx.t('giveaways.endsAt', { time: `<t:${ends}:R>` }),
  ];
  return embed(g.ended ? COLORS.muted : COLORS.primary).setTitle(`🎉 ${g.prize}`).setDescription(lines.join('\n'));
}

function enterRow(ctx: CommandContext, disabled = false) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('giveaways:enter')
      .setLabel(ctx.t('giveaways.enter'))
      .setEmoji('🎉')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
  );
}

export async function endGiveaway(ctx: BotContext, giveaway: Giveaway, reroll = false): Promise<string[]> {
  const giveaways = repo(ctx.db, GiveawayRepository);
  const winners = drawWinners(giveaways.entries(giveaway.id), giveaway.winnerCount, {
    exclude: reroll ? giveaway.winners : [],
  });
  if (reroll) giveaways.setWinners(giveaway.id, winners);
  else if (!giveaways.finish(giveaway.id, winners)) return [];

  const guild = ctx.client.guilds.cache.get(giveaway.guildId);
  if (!guild) return winners;
  const cctx = commandContext(ctx, guild.id, guild.preferredLocale);
  const channel = await fetchTextChannel(guild, giveaway.channelId);
  if (!channel) return winners;

  const updated = { ...giveaway, ended: true, winners };
  if (giveaway.messageId) {
    const message = await channel.messages.fetch(giveaway.messageId).catch(() => null);
    await message
      ?.edit({ embeds: [giveawayEmbed(updated, cctx, giveaways.countEntries(giveaway.id))], components: [enterRow(cctx, true)] })
      .catch(() => undefined);
  }
  await channel
    .send({
      content: winners.length
        ? cctx.t(reroll ? 'giveaways.rerolled' : 'giveaways.won', { winners: winners.map((id) => `<@${id}>`).join(', '), prize: giveaway.prize })
        : cctx.t('giveaways.noEntries', { prize: giveaway.prize }),
      allowedMentions: { users: winners },
      ...(giveaway.messageId ? { reply: { messageReference: giveaway.messageId, failIfNotExists: false } } : {}),
    })
    .catch(() => undefined);
  return winners;
}

async function tick(ctx: BotContext) {
  for (const giveaway of repo(ctx.db, GiveawayRepository).due()) {
    if (!ctx.settings.isEnabled(giveaway.guildId, 'giveaways')) continue;
    await endGiveaway(ctx, giveaway).catch((error: unknown) =>
      ctx.logger.error({ err: error, giveawayId: giveaway.id }, 'Failed to end giveaway'),
    );
  }
}

const enter: ComponentHandler = {
  id: 'giveaways:enter',
  cooldown: 2,
  async execute(interaction, ctx) {
    if (!interaction.isButton()) return;
    const giveaways = repo(ctx.db, GiveawayRepository);
    const giveaway = giveaways.getByMessage(interaction.guildId, interaction.message.id);
    if (!giveaway || giveaway.ended || giveaway.endsAt <= Date.now()) {
      await interaction.reply({ content: ctx.t('giveaways.closed'), flags: MessageFlags.Ephemeral });
      return;
    }
    const result = giveaways.toggleEntry(giveaway.id, interaction.user.id);
    await interaction.reply({
      content: ctx.t(result === 'joined' ? 'giveaways.joined' : 'giveaways.left', { count: giveaways.countEntries(giveaway.id) }),
      flags: MessageFlags.Ephemeral,
    });
  },
};

const giveaway: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('giveaway'), 'cmd.giveaway')
    .addSubcommand((s) =>
      localize(s.setName('start'), 'cmd.giveaway.start')
        .addStringOption((o) => localize(o.setName('duration'), 'opt.duration').setRequired(true).setMaxLength(20))
        .addIntegerOption((o) => localize(o.setName('winners'), 'opt.winners').setRequired(true).setMinValue(1).setMaxValue(20))
        .addStringOption((o) => localize(o.setName('prize'), 'opt.prize').setRequired(true).setMaxLength(200))
        .addChannelOption((o) => localize(o.setName('channel'), 'opt.channel').addChannelTypes(ChannelType.GuildText)),
    )
    .addSubcommand((s) =>
      localize(s.setName('end'), 'cmd.giveaway.end').addStringOption((o) =>
        localize(o.setName('message_id'), 'opt.messageId').setRequired(true),
      ),
    )
    .addSubcommand((s) =>
      localize(s.setName('reroll'), 'cmd.giveaway.reroll').addStringOption((o) =>
        localize(o.setName('message_id'), 'opt.messageId').setRequired(true),
      ),
    )
    .addSubcommand((s) => localize(s.setName('list'), 'cmd.giveaway.list')),
  userPermissions: [PermissionFlagsBits.ManageGuild],
  async execute(interaction, ctx) {
    const giveaways = repo(ctx.db, GiveawayRepository);
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });
    const sub = interaction.options.getSubcommand();

    if (sub === 'start') {
      const duration = parseDuration(interaction.options.getString('duration', true));
      if (!duration || duration < 10_000 || duration > MAX_DURATION_MS) return reply(ctx.t('giveaways.invalidDuration'));
      const channel = interaction.options.getChannel('channel') ?? interaction.channel;
      if (!channel || channel.type !== ChannelType.GuildText) return reply(ctx.t('common.invalidChannel'));
      const created = giveaways.create({
        guildId: interaction.guildId,
        channelId: channel.id,
        hostId: interaction.user.id,
        prize: interaction.options.getString('prize', true),
        winnerCount: interaction.options.getInteger('winners', true),
        endsAt: Date.now() + duration,
      });
      try {
        const message = await channel.send({ embeds: [giveawayEmbed(created, ctx, 0)], components: [enterRow(ctx)] });
        giveaways.attachMessage(created.id, message.id);
      } catch (error) {
        giveaways.delete(created.id);
        throw error;
      }
      return reply(ctx.t('giveaways.started', { channel: channel.toString() }));
    }

    if (sub === 'list') {
      const active = giveaways.active(interaction.guildId);
      return reply(
        active.length
          ? active.map((g) => `• **${g.prize}** — <#${g.channelId}> — <t:${Math.floor(g.endsAt / 1000)}:R> (\`${g.messageId}\`)`).join('\n')
          : ctx.t('giveaways.none'),
      );
    }

    const found = giveaways.getByMessage(interaction.guildId, interaction.options.getString('message_id', true));
    if (!found) return reply(ctx.t('giveaways.notFound'));
    if (sub === 'end') {
      if (found.ended) return reply(ctx.t('giveaways.alreadyEnded'));
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await endGiveaway(ctx, found);
      return interaction.editReply(ctx.t('common.done'));
    }
    if (!found.ended) return reply(ctx.t('giveaways.notEnded'));
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    await endGiveaway(ctx, found, true);
    return interaction.editReply(ctx.t('common.done'));
  },
};

export default defineModule({
  name: 'giveaways',
  commands: [giveaway],
  components: [enter],
  start(ctx) {
    void tick(ctx);
    timer = setInterval(() => void tick(ctx), 15_000);
    timer.unref();
  },
  stop() {
    clearInterval(timer);
  },
});
