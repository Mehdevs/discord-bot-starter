import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import { MODULE_NAMES, type ModuleName } from '../../config/guild.js';
import { COLORS, embed } from '../../core/discord.js';
import { defineModule, type SlashCommand } from '../../core/types.js';
import { localize, type Locale } from '../../i18n/index.js';

const ping: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('ping'), 'cmd.ping'),
  cooldown: 5,
  async execute(interaction, { t }) {
    await interaction.reply({
      content: t('core.pong', { ws: Math.round(interaction.client.ws.ping), api: Date.now() - interaction.createdTimestamp }),
      flags: MessageFlags.Ephemeral,
    });
  },
};

const help: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('help'), 'cmd.help'),
  async execute(interaction, ctx) {
    const byModule = new Map<string, string[]>();
    for (const command of ctx.registry.commands.values()) {
      if (command.module !== 'core' && !ctx.config.modules[command.module]) continue;
      const json = command.data.toJSON();
      const description = (ctx.locale === 'fr' && json.description_localizations?.fr) || json.description;
      const list = byModule.get(command.module) ?? [];
      list.push(`\`/${json.name}\` — ${description}`);
      byModule.set(command.module, list);
    }
    const result = embed().setTitle(ctx.t('core.helpTitle'));
    for (const [module, lines] of byModule) result.addFields({ name: module, value: lines.join('\n') });
    await interaction.reply({ embeds: [result], flags: MessageFlags.Ephemeral });
  },
};

const config: SlashCommand = {
  data: localize(new SlashCommandBuilder().setName('config'), 'cmd.config')
    .addSubcommand((s) => localize(s.setName('view'), 'cmd.config.view'))
    .addSubcommand((s) =>
      localize(s.setName('module'), 'cmd.config.module')
        .addStringOption((o) =>
          localize(o.setName('name'), 'opt.module')
            .setRequired(true)
            .addChoices(...MODULE_NAMES.map((name) => ({ name, value: name }))),
        )
        .addBooleanOption((o) => localize(o.setName('enabled'), 'opt.enabled').setRequired(true)),
    )
    .addSubcommand((s) =>
      localize(s.setName('language'), 'cmd.config.language').addStringOption((o) =>
        localize(o.setName('locale'), 'opt.locale')
          .setRequired(true)
          .addChoices({ name: 'auto', value: 'auto' }, { name: 'English', value: 'en' }, { name: 'Français', value: 'fr' }),
      ),
    )
    .addSubcommand((s) => localize(s.setName('reset'), 'cmd.config.reset')),
  userPermissions: [PermissionFlagsBits.ManageGuild],
  async execute(interaction, { settings, t, config: current }) {
    const guildId = interaction.guildId;
    switch (interaction.options.getSubcommand()) {
      case 'module': {
        const name = interaction.options.getString('name', true) as ModuleName;
        const enabled = interaction.options.getBoolean('enabled', true);
        settings.update(guildId, { modules: { [name]: enabled } });
        await interaction.reply({
          content: t(enabled ? 'core.moduleEnabled' : 'core.moduleDisabledNow', { module: name }),
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      case 'language': {
        const value = interaction.options.getString('locale', true);
        settings.update(guildId, { locale: value === 'auto' ? null : (value as Locale) });
        await interaction.reply({ content: t('core.languageSet', { locale: value }), flags: MessageFlags.Ephemeral });
        return;
      }
      case 'reset': {
        settings.reset(guildId);
        await interaction.reply({ content: t('core.configReset'), flags: MessageFlags.Ephemeral });
        return;
      }
      default: {
        const modules = MODULE_NAMES.map((m) => `${current.modules[m] ? '🟢' : '🔴'} ${m}`).join('\n');
        const channel = (id: string | null) => (id ? `<#${id}>` : '—');
        const view = embed(COLORS.info)
          .setTitle(t('core.configTitle', { guild: interaction.guild.name }))
          .addFields(
            { name: t('core.configModules'), value: modules, inline: true },
            {
              name: t('core.configChannels'),
              value: [
                `Mod log: ${channel(current.moderation.modLogChannelId)}`,
                `Logs: ${channel(current.logging.channelId)}`,
                `Welcome: ${channel(current.welcome.channelId)}`,
                `Goodbye: ${channel(current.welcome.goodbyeChannelId)}`,
                `Transcripts: ${channel(current.tickets.transcriptChannelId)}`,
              ].join('\n'),
              inline: true,
            },
            { name: t('core.configLanguage'), value: current.locale ?? 'auto', inline: true },
          );
        await interaction.reply({ embeds: [view], flags: MessageFlags.Ephemeral });
      }
    }
  },
};

export default defineModule({
  name: 'core',
  commands: [ping, help, config],
});
