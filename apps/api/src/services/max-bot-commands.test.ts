import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildMaxCommandReply, MAX_GROUP_INVITE } from './max-bot-commands.js';

describe('MAX resident bot commands', () => {
  it('/start and /help include the public site, group invite and binding instructions', () => {
    for (const command of ['/start', '/help@spk_bot']) {
      const reply = buildMaxCommandReply(command, { siteUrl: 'https://example.test/' });
      assert.ok(reply?.includes('https://example.test/'));
      assert.ok(reply?.includes(MAX_GROUP_INVITE));
      assert.ok(reply?.includes('/api/max/link-challenge'));
    }
  });

  it('/status formats current public infrastructure data', () => {
    const reply = buildMaxCommandReply('/status', { infrastructure: { items: [
      { id: 'power', title: 'Электросети', status: 'warning', stateLabel: 'Есть замечания', detail: 'План работ опубликован' },
      { id: 'waste', title: 'ТКО', status: 'ok', stateLabel: 'Договор действует', detail: 'Вывоз по графику' },
    ] } });
    assert.ok(reply?.includes('Электросети: Есть замечания'));
    assert.ok(reply?.includes('ТКО: Договор действует'));
  });

  it('/status falls back to anonymized neutral data when section is empty', () => {
    const reply = buildMaxCommandReply('/status', { infrastructure: null });
    assert.ok(reply?.includes('сведения пока не опубликованы'));
    assert.ok(!reply?.includes('user-'));
  });

  it('/budget shows the two planned FEO totals and labels them as a plan', () => {
    const reply = buildMaxCommandReply('/budget');
    assert.ok(reply?.includes('3 277 839,76 ₽'));
    assert.ok(reply?.includes('1 370 370,20 ₽'));
    assert.ok(reply?.includes('плановые суммы по ФЭО'));
  });

  it('/links lists MAX, WhatsApp, VK and Telegram', () => {
    const reply = buildMaxCommandReply('/links');
    assert.ok(reply?.includes(MAX_GROUP_INVITE));
    assert.ok(reply?.includes('https://chat.whatsapp.com/'));
    assert.ok(reply?.includes('https://vk.com/club228905465'));
    assert.ok(reply?.includes('https://t.me/SPK_Khoroshovo_1'));
  });

  it('returns null for unknown commands', () => {
    assert.equal(buildMaxCommandReply('/unknown'), null);
  });
});
