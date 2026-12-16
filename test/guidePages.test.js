const test = require('node:test');
const assert = require('node:assert/strict');

const { buildGuidePagePayload, buildGuideStatus } = require('../src/commands/guidePages');

test('guide buttons use the raw REST wire shape Discord requires', () => {
  const payload = buildGuidePagePayload({ guildCfg: {}, config: {}, guildId: '1', ownerId: 'u1', page: 1 });

  assert.equal(payload.buttons.length, 2);
  for (const button of payload.buttons) {
    assert.equal(button.type, 2, 'buttons need an explicit type for raw component payloads');
    assert.equal(typeof button.custom_id, 'string', 'raw buttons need custom_id, not customId');
    assert.equal(typeof button.style, 'number');
    assert.equal(typeof button.label, 'string');
  }
});

test('guide buttons carry the owner id and target page in custom_id', () => {
  const first = buildGuidePagePayload({ guildCfg: {}, config: {}, guildId: '1', ownerId: 'u9', page: 1 });
  const middle = buildGuidePagePayload({ guildCfg: {}, config: {}, guildId: '1', ownerId: 'u9', page: 3 });

  assert.deepEqual(first.buttons.map((b) => b.custom_id), ['guide_page:u9:0', 'guide_page:u9:2']);
  assert.deepEqual(middle.buttons.map((b) => b.custom_id), ['guide_page:u9:2', 'guide_page:u9:4']);
  assert.equal(first.buttons[0].disabled, true);
  assert.equal(first.buttons[1].disabled, false);
});

test('guide last page disables next and clamps out of range pages', () => {
  const last = buildGuidePagePayload({ guildCfg: {}, config: {}, guildId: '1', ownerId: 'u1', page: 5 });
  const over = buildGuidePagePayload({ guildCfg: {}, config: {}, guildId: '1', ownerId: 'u1', page: 99 });
  const under = buildGuidePagePayload({ guildCfg: {}, config: {}, guildId: '1', ownerId: 'u1', page: 0 });

  assert.equal(last.page, 5);
  assert.equal(last.buttons[1].disabled, true);
  assert.equal(over.page, 5);
  assert.equal(under.page, 1);
});

test('guide status reports defaults for a guild with no config yet', () => {
  const status = buildGuideStatus(undefined, {}, '123');

  assert.equal(status.knowledgeCount, 0);
  assert.equal(status.disabledCount, 0);
  assert.equal(status.honeypotCount, 0);
  assert.equal(status.byokActive, false);
  assert.equal(status.webSearchEnabled, true);
  assert.equal(status.autoRespondEnabled, true);
});
