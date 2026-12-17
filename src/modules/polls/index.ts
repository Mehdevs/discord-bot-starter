import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { commandContext } from '../../core/context.js';
import { COLORS, embed, fetchTextChannel, truncate } from '../../core/discord.js';
import { parseDuration } from '../../core/duration.js';
import { defineModule, type BotContext, type CommandContext, type ComponentHandler, type SlashCommand } from '../../core/types.js';
import type { Db } from '../../db/database.js';
import { repo } from '../../db/repository.js';
import { localize } from '../../i18n/index.js';
import { parseOptions, renderResults, tally } from './tally.js';

interface Poll {
  id: number;
  guildId: string;
  channelId: string;
  messageId: string | null;
  authorId: string;
  question: string;
  options: string[];
  endsAt: number | null;
  closed: boolean;
}

type PollRow = Omit<Poll, 'options' | 'closed' | 'guildId' | 'channelId' | 'messageId' | 'authorId' | 'endsAt'> & {
  guild_id: string;
  channel_id: string;
  message_id: string | null;
  author_id: string;
  options: string;
  ends_at: number | null;
  closed: number;
};

const toPoll = (r: PollRow): Poll => ({
  id: r.id,
  guildId: r.guild_id,
  channelId: r.channel_id,
  messageId: r.message_id,
  authorId: r.author_id,
  question: r.question,
  options: JSON.parse(r.options) as string[],
  endsAt: r.ends_at,
  closed: r.closed === 1,
});

class PollRepository {
  constructor(private readonly db: Db) {}

  create(p: Pick<Poll, 'guildId' | 'channelId' | 'authorId' | 'question' | 'options' | 'endsAt'>): Poll {
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO polls (guild_id, channel_id, author_id, question, options, ends_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(p.guildId, p.channelId, p.authorId, p.question, JSON.stringify(p.options), p.endsAt);
    return this.get(Number(lastInsertRowid)) as Poll;
  }

  get(id: number): Poll | null {
    const row = this.db.prepare('SELECT * FROM polls WHERE id = ?').get(id) as PollRow | undefined;
    return row ? toPoll(row) : null;
  }

  getByMessage(guildId: string, messageId: string): Poll | null {
    const row = this.db.prepare('SELECT * FROM polls WHERE guild_id = ? AND message_id = ?').get(guildId, messageId) as PollRow | undefined;
    return row ? toPoll(row) : null;
  }

  attachMessage(id: number, messageId: string) {
    this.db.prepare('UPDATE polls SET message_id = ? WHERE id = ?').run(messageId, id);
  }

  delete(id: number) {
    this.db.prepare('DELETE FROM polls WHERE id = ?').run(id);
  }

  vote(id: number, userId: string, optionIndex: number): 'added' | 'changed' | 'removed' {
    const existing = this.db.prepare('SELECT option_index FROM poll_votes WHERE poll_id = ? AND user_id = ?').get(id, userId) as
      | { option_index: number }
      | undefined;
    if (existing?.option_index === optionIndex) {
      this.db.prepare('DELETE FROM poll_votes WHERE poll_id = ? AND user_id = ?').run(id, userId);
      return 'removed';
    }
    this.db
      .prepare(
        `INSERT INTO poll_votes (poll_id, user_id, option_index) VALUES (?, ?, ?)
         ON CONFLICT (poll_id, user_id) DO UPDATE SET option_index = excluded.option_index`,
      )
      .run(id, userId, optionIndex);
    return existing ? 'changed' : 'added';
  }

  votes(id: number): number[] {
    return (this.db.prepare('SELECT option_index FROM poll_votes WHERE poll_id = ?').all(id) as { option_index: number }[]).map(
      (r) => r.option_index,
    );
  }

  close(id: number): boolean {
    return this.db.prepare('UPDATE polls SET closed = 1 WHERE id = ? AND closed = 0').run(id).changes > 0;
  }

  due(now = Date.now()): Poll[] {
    return (this.db.prepare('SELECT * FROM polls WHERE closed = 0 AND ends_at IS NOT NULL AND ends_at <= ?').all(now) as PollRow[]).map(toPoll);
  }
}

let timer: NodeJS.Timeout | undefined;

function render(poll: Poll, ctx: CommandContext, votes: number[]) {
  const counts = tally(poll.options.length, votes);
  const footer = poll.closed
    ? ctx.t('polls.closedFooter', { total: votes.length })
    : ctx.t('polls.footer', { total: votes.length });
  const result = embed(poll.closed ? COLORS.muted : COLORS.info)
    .setTitle(`📊 ${truncate(poll.question, 250)}`)
    .setDescription(renderResults(poll.options, counts))
    .setFooter({ text: footer });
  if (poll.endsAt && !poll.closed) result.addFields({ name: ctx.t('polls.ends'), value: `<t:${Math.floor(poll.endsAt / 1000)}:R>` });

  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  poll.options.forEach((option, i) => {
    if (i % 5 === 0) rows.push(new ActionRowBuilder<ButtonBuilder>());
    rows.at(-1)?.addComponents(
      new ButtonBuilder()
        .setCustomId(`polls:vote:${i}`)
        .setLabel(truncate(`${i + 1}. ${option}`, 80))
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(poll.closed),
    );
  });
  return { embeds: [result], components: rows };
}

async function closePoll(ctx: BotContext, poll: Poll) {
  const polls = repo(ctx.db, PollRepository);
  if (!polls.close(poll.id)) return;
  const guild = ctx.client.guilds.cache.get(poll.guildId);
  if (!guild || !poll.messageId) return;
  const channel = await fetchTextChannel(guild, poll.channelId);
  const message = await channel?.messages.fetch(poll.messageId).catch(() => null);
  const cctx = commandContext(ctx, guild.id, guild.preferredLocale);
  await message?.edit(render({ ...poll, closed: true }, cctx, polls.votes(poll.id))).catch(() => undefined);
}

const vote: ComponentHandler = {
  id: 'polls:vote',
  cooldown: 1,
  async execute(interaction, ctx, [rawIndex]) {
    if (!interaction.isButton()) return;
    const polls = repo(ctx.db, PollRepository);
    const poll = polls.getByMessage(interaction.guildId, interaction.message.id);
    const index = Number(rawIndex);
    if (!poll || poll.closed || (poll.endsAt && poll.endsAt <= Date.now()) || !poll.options[index]) {
      await interaction.reply({ content: ctx.t('polls.closed'), flags: MessageFlags.Ephemeral });
      return;
    }
    const result = polls.vote(poll.id, interaction.user.id, index);
    await interaction.update(render(poll, ctx, polls.votes(poll.id)));
    await interaction.followUp({
      content: ctx.t(`polls.vote.${result}`, { option: poll.options[index] as string }),
      flags: MessageFlags.Ephemeral,
    });
  },
};

const poll: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('poll'), 'cmd.poll')
    .addSubcommand((s) =>
      localize(s.setName('create'), 'cmd.poll.create')
        .addStringOption((o) => localize(o.setName('question'), 'opt.question').setRequired(true).setMaxLength(250))
        .addStringOption((o) => localize(o.setName('options'), 'opt.pollOptions').setRequired(true).setMaxLength(1000))
        .addStringOption((o) => localize(o.setName('duration'), 'opt.duration').setMaxLength(20)),
    )
    .addSubcommand((s) =>
      localize(s.setName('close'), 'cmd.poll.close').addStringOption((o) =>
        localize(o.setName('message_id'), 'opt.messageId').setRequired(true),
      ),
    ),
  cooldown: 10,
  async execute(interaction, ctx) {
    const polls = repo(ctx.db, PollRepository);
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral });

    if (interaction.options.getSubcommand() === 'close') {
      const found = polls.getByMessage(interaction.guildId, interaction.options.getString('message_id', true));
      if (!found) return reply(ctx.t('polls.notFound'));
      if (found.authorId !== interaction.user.id && !interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages)) {
        return reply(ctx.t('polls.notAuthor'));
      }
      await closePoll(ctx, found);
      return reply(ctx.t('common.done'));
    }

    const options = parseOptions(interaction.options.getString('options', true)).map((o) => truncate(o, 100));
    if (options.length < 2 || options.length > 10) return reply(ctx.t('polls.invalidOptions'));
    const rawDuration = interaction.options.getString('duration');
    const duration = rawDuration ? parseDuration(rawDuration) : null;
    if (rawDuration && (!duration || duration > 30 * 86_400_000)) return reply(ctx.t('giveaways.invalidDuration'));
    const channel = interaction.channel;
    if (!channel?.isSendable()) return reply(ctx.t('common.invalidChannel'));

    const created = polls.create({
      guildId: interaction.guildId,
      channelId: channel.id,
      authorId: interaction.user.id,
      question: interaction.options.getString('question', true),
      options,
      endsAt: duration ? Date.now() + duration : null,
    });
    try {
      const response = await interaction.reply({ ...render(created, ctx, []), withResponse: true });
      const messageId = response.resource?.message?.id;
      if (messageId) polls.attachMessage(created.id, messageId);
    } catch (error) {
      polls.delete(created.id);
      throw error;
    }
  },
};

async function tick(ctx: BotContext) {
  for (const due of repo(ctx.db, PollRepository).due()) {
    await closePoll(ctx, due).catch((error: unknown) => ctx.logger.error({ err: error, pollId: due.id }, 'Failed to close poll'));
  }
}

export default defineModule({
  name: 'polls',
  commands: [poll],
  components: [vote],
  start(ctx) {
    void tick(ctx);
    timer = setInterval(() => void tick(ctx), 20_000);
    timer.unref();
  },
  stop() {
    clearInterval(timer);
  },
});
