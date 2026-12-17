export interface TranscriptMessage {
  authorTag: string;
  authorId: string;
  content: string;
  createdAt: number;
  attachments: string[];
  embedCount: number;
}

export interface TranscriptMeta {
  ticketId: number;
  guildName: string;
  channelName: string;
  ownerTag: string;
  subject: string | null;
  closedBy: string;
  generatedAt: number;
}

export function renderTranscript(meta: TranscriptMeta, messages: readonly TranscriptMessage[]): string {
  const sorted = [...messages].sort((a, b) => a.createdAt - b.createdAt);
  const header = [
    `Ticket #${meta.ticketId} — ${meta.guildName} / #${meta.channelName}`,
    `Owner: ${meta.ownerTag}`,
    `Subject: ${meta.subject ?? '-'}`,
    `Closed by: ${meta.closedBy}`,
    `Generated: ${new Date(meta.generatedAt).toISOString()}`,
    `Messages: ${sorted.length}`,
    '='.repeat(60),
  ];
  const body = sorted.map((message) => {
    const extras = [
      ...message.attachments.map((url) => `  [attachment] ${url}`),
      ...(message.embedCount ? [`  [${message.embedCount} embed(s)]`] : []),
    ];
    const content = message.content ? message.content.split('\n').map((line) => `  ${line}`).join('\n') : '';
    return [`[${new Date(message.createdAt).toISOString()}] ${message.authorTag} (${message.authorId})`, content, ...extras]
      .filter(Boolean)
      .join('\n');
  });
  return [...header, ...body, ''].join('\n');
}
