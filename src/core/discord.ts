import {
  EmbedBuilder,
  type Guild,
  type GuildTextBasedChannel,
  type Message,
  type MessageCreateOptions,
} from 'discord.js';

export const COLORS = {
  primary: 0x5865f2,
  success: 0x57f287,
  warning: 0xfee75c,
  danger: 0xed4245,
  info: 0x3498db,
  muted: 0x99aab5,
} as const;

export function embed(color: number = COLORS.primary): EmbedBuilder {
  return new EmbedBuilder().setColor(color).setTimestamp();
}

export async function fetchTextChannel(guild: Guild, channelId: string | null | undefined): Promise<GuildTextBasedChannel | null> {
  if (!channelId) return null;
  const channel = guild.channels.cache.get(channelId) ?? (await guild.channels.fetch(channelId).catch(() => null));
  return channel?.isTextBased() ? channel : null;
}

export async function sendToChannel(
  guild: Guild,
  channelId: string | null | undefined,
  payload: string | MessageCreateOptions,
): Promise<Message | null> {
  const channel = await fetchTextChannel(guild, channelId);
  if (!channel) return null;
  return channel.send(payload).catch(() => null);
}

export function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function fillTemplate(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in vars ? String(vars[key]) : match));
}
