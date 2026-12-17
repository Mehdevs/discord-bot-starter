import { Events, MessageFlags, PermissionFlagsBits, SlashCommandBuilder, type Message } from 'discord.js';
import { truncate } from '../../core/discord.js';
import { defineEvent, defineModule, type SlashCommand } from '../../core/types.js';
import { repo } from '../../db/repository.js';
import { localize } from '../../i18n/index.js';
import { CustomCommandStore, normalizeName, parseTrigger, renderResponse } from './store.js';

const onMessage = defineEvent({
  name: Events.MessageCreate,
  async execute(ctx, message: Message) {
    if (!message.inGuild() || message.author.bot || !ctx.settings.isEnabled(message.guildId, 'customCommands')) return;
    const trigger = parseTrigger(message.content, ctx.settings.get(message.guildId).customCommands.prefix);
    if (!trigger) return;
    if (ctx.cooldowns.consume(`cc:${message.guildId}`, message.author.id, 3) > 0) return;
    const command = repo(ctx.db, CustomCommandStore).use(message.guildId, trigger.name);
    if (!command) return;
    await message.channel
      .send({
        content: renderResponse(command.response, {
          user: message.author.toString(),
          username: message.author.username,
          server: message.guild.name,
          channel: message.channel.toString(),
          args: trigger.args,
        }).slice(0, 2000),
        allowedMentions: { users: [message.author.id] },
      })
      .catch(() => undefined);
  },
});

const cc: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('cc'), 'cmd.cc')
    .addSubcommand((s) =>
      localize(s.setName('set'), 'cmd.cc.set')
        .addStringOption((o) => localize(o.setName('name'), 'opt.ccName').setRequired(true).setMaxLength(32))
        .addStringOption((o) => localize(o.setName('response'), 'opt.ccResponse').setRequired(true).setMaxLength(1800)),
    )
    .addSubcommand((s) =>
      localize(s.setName('remove'), 'cmd.cc.remove').addStringOption((o) =>
        localize(o.setName('name'), 'opt.ccName').setRequired(true).setAutocomplete(true),
      ),
    )
    .addSubcommand((s) => localize(s.setName('list'), 'cmd.cc.list'))
    .addSubcommand((s) =>
      localize(s.setName('run'), 'cmd.cc.run').addStringOption((o) =>
        localize(o.setName('name'), 'opt.ccName').setRequired(true).setAutocomplete(true),
      ),
    )
    .addSubcommand((s) =>
      localize(s.setName('prefix'), 'cmd.cc.prefix').addStringOption((o) =>
        localize(o.setName('prefix'), 'opt.prefix').setRequired(true).setMinLength(1).setMaxLength(3),
      ),
    ),
  async autocomplete(interaction, ctx) {
    const focused = interaction.options.getFocused().toLowerCase();
    const names = repo(ctx.db, CustomCommandStore).search(interaction.guildId, focused);
    await interaction.respond(names.map((name) => ({ name, value: name })));
  },
  async execute(interaction, ctx) {
    const store = repo(ctx.db, CustomCommandStore);
    const sub = interaction.options.getSubcommand();
    const reply = (content: string) => interaction.reply({ content, flags: MessageFlags.Ephemeral, allowedMentions: { parse: [] } });
    const manager = interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild);

    if (sub === 'list') {
      const commands = store.list(interaction.guildId);
      const prefix = ctx.config.customCommands.prefix;
      return reply(commands.length ? truncate(commands.map((c) => `\`${prefix}${c.name}\` (${c.uses})`).join(', '), 1900) : ctx.t('cc.none'));
    }

    if (sub === 'run') {
      const name = normalizeName(interaction.options.getString('name', true));
      const command = name ? store.use(interaction.guildId, name) : null;
      if (!command) return reply(ctx.t('cc.notFound'));
      return interaction.reply({
        content: renderResponse(command.response, {
          user: interaction.user.toString(),
          username: interaction.user.username,
          server: interaction.guild.name,
          channel: interaction.channel?.toString() ?? '',
          args: '',
        }).slice(0, 2000),
        allowedMentions: { users: [interaction.user.id] },
      });
    }

    if (!manager) return reply(ctx.t('core.missingUserPermissions', { permissions: 'Manage Guild' }));

    if (sub === 'prefix') {
      ctx.settings.update(interaction.guildId, { customCommands: { prefix: interaction.options.getString('prefix', true) } });
      return reply(ctx.t('common.saved'));
    }

    const name = normalizeName(interaction.options.getString('name', true));
    if (!name) return reply(ctx.t('cc.invalidName'));

    if (sub === 'remove') return reply(ctx.t(store.remove(interaction.guildId, name) ? 'cc.removed' : 'cc.notFound', { name }));

    const result = store.upsert(interaction.guildId, name, interaction.options.getString('response', true), interaction.user.id);
    return reply(ctx.t(`cc.${result}`, { name }));
  },
};

export default defineModule({
  name: 'customCommands',
  commands: [cc],
  events: [onMessage],
});
