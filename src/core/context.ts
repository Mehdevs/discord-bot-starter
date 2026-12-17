import type { Guild } from 'discord.js';
import { createTranslator, resolveLocale } from '../i18n/index.js';
import type { BotContext, CommandContext } from './types.js';

export function commandContext(ctx: BotContext, guildId: string, discordLocale?: string | null): CommandContext {
  const config = ctx.settings.get(guildId);
  const locale = resolveLocale(config.locale, discordLocale, ctx.env.DEFAULT_LOCALE);
  return { ...ctx, config, locale, t: createTranslator(locale) };
}

export function guildContext(ctx: BotContext, guild: Guild): CommandContext {
  return commandContext(ctx, guild.id, guild.preferredLocale);
}
