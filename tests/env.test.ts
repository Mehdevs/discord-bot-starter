import { describe, expect, it } from 'vitest';
import { EnvError, parseEnv } from '../src/config/env.js';

const base = { DISCORD_TOKEN: 'abc', DISCORD_CLIENT_ID: '123456789012345678' };

describe('parseEnv', () => {
  it('applies defaults', () => {
    const env = parseEnv(base);
    expect(env.DATABASE_PATH).toBe('./data/bot.sqlite');
    expect(env.DEFAULT_LOCALE).toBe('en');
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.OWNER_IDS).toEqual([]);
    expect(env.DEV_GUILD_ID).toBeUndefined();
  });

  it('treats empty strings as unset and splits comma lists', () => {
    const env = parseEnv({
      ...base,
      DEV_GUILD_ID: '',
      LOG_LEVEL: '',
      OWNER_IDS: ' 123456789012345678 , 223456789012345678 ',
      DISABLED_MODULES: 'polls,giveaways',
    });
    expect(env.DEV_GUILD_ID).toBeUndefined();
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.OWNER_IDS).toEqual(['123456789012345678', '223456789012345678']);
    expect(env.DISABLED_MODULES).toEqual(['polls', 'giveaways']);
  });

  it('reports every invalid field', () => {
    try {
      parseEnv({ DISCORD_CLIENT_ID: 'nope', DEFAULT_LOCALE: 'de' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(EnvError);
      const issues = (error as EnvError).issues.join('\n');
      expect(issues).toContain('DISCORD_TOKEN');
      expect(issues).toContain('DISCORD_CLIENT_ID');
      expect(issues).toContain('DEFAULT_LOCALE');
    }
  });

  it('never includes the token value in error messages', () => {
    expect(() => parseEnv({ DISCORD_TOKEN: 'super-secret', DISCORD_CLIENT_ID: 'x' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('super-secret') }),
    );
  });
});
