const test = require('node:test');
const assert = require('node:assert/strict');

const {
  sanitizeAiOutput,
  analyzeAiOutput,
  stripLeakedPromptLines,
  looksLikeMemberFactsLeak,
  looksLikeCorruptedModelOutput,
  looksLikeNoResponseNeeded,
  collapseRepetitiveLines,
} = require('../src/ai/outputSanitizer');

test('blocks leaked member identity line with id and tag', () => {
  const input = 'alex (id 123456789012345678) | tag alex_4321';
  const result = sanitizeAiOutput(input);

  assert.equal(result.text, '');
  assert.equal(looksLikeMemberFactsLeak(input), true);
  assert.equal(result.analysis.reasons.includes('member-facts-leak'), true);
});

test('blocks leaked member facts role/perms line', () => {
  const input =
    '- alex (id 123456789012345678) | tag alex_4321: roles mod; perms admin yes, manage guild no';
  const analysis = analyzeAiOutput(input);

  assert.equal(analysis.flags.memberFactsLeak, true);
  assert.equal(analysis.reasons.includes('member-facts-leak'), true);
});

test('keeps normal sentence that mentions user id without leak shape', () => {
  const input = 'your user id is 123456789012345678 if you need it';
  const result = sanitizeAiOutput(input);

  assert.equal(result.text, input);
  assert.equal(result.analysis.reasons.includes('member-facts-leak'), false);
});

test('allows safe public role/perms summary without id/tag metadata', () => {
  const input = 'goose: roles helper, mod; perms admin no, manage guild yes, manage messages yes';
  const result = sanitizeAiOutput(input);

  assert.equal(result.text, input);
  assert.equal(result.analysis.reasons.includes('member-facts-leak'), false);
});

test('blocks internal member-facts bullet shape even without explicit id/tag', () => {
  const input = '- goose: roles helper, mod; perms admin no, manage guild yes, manage messages yes';
  const result = sanitizeAiOutput(input);

  assert.equal(result.text, '');
  assert.equal(result.analysis.reasons.includes('member-facts-leak'), true);
});

test('blocks colon roles/perms leak without dash prefix', () => {
  const input = "bqc5: roles Waspire (GOAT), Staff, Server Booster, Overclocked (Lv. 100) (MAX), Ultimate Plus (Lv. 70), Ultimate (Lv. 50), Expert (Lv. 30), Wasp's Favourite (Lv. 25), Advanced (Lv. 20), Beginner (Lv. 10), Active (Lv. 5), Hottie (Lv. 1) (+1 more); perms admin yes, manage guild yes, manage messages yes, ban yes, kick yes, timeout yes";
  const result = sanitizeAiOutput(input);

  assert.equal(result.text, '');
  assert.equal(result.analysis.reasons.includes('member-facts-leak'), true);
});

test('strips leaked member facts line from mixed multi-line output', () => {
  const input = [
    'sure, here you go',
    'alex (id 123456789012345678) | tag alex_4321',
    'ask me anything else',
  ].join('\n');

  const stripped = stripLeakedPromptLines(input);
  assert.equal(stripped, 'sure, here you go\nask me anything else');
});

test('truncates long valid text at relaxed sanitizer cap', () => {
  const input = Array.from({ length: 180 }, (_, i) => `token${i} detail${i % 7}`).join(' ');
  const result = sanitizeAiOutput(input);

  assert.equal(result.text.length, 1800);
  assert.equal(result.text, input.slice(0, 1800));
});

test('keeps at most two duplicate normalized lines', () => {
  const out = collapseRepetitiveLines([
    'hello world',
    'hello world',
    'hello world',
    'ok then',
    'ok then',
    'ok then',
  ]);

  assert.deepEqual(out, ['hello world', 'hello world', 'ok then', 'ok then']);
});

test('blocks sensitive bot/server ip disclosure claims', () => {
  const input = 'the server ip is 123.45.67.89';
  const result = sanitizeAiOutput(input);

  assert.equal(result.text, '');
  assert.equal(result.analysis.reasons.includes('ip-disclosure'), true);
});

test('allows generic ip examples that are not bot/server disclosure', () => {
  const input = 'use 127.0.0.1 for localhost testing';
  const result = sanitizeAiOutput(input);

  assert.equal(result.text, input);
  assert.equal(result.analysis.reasons.includes('ip-disclosure'), false);
});

test('blocks obfuscated bot ip disclosure', () => {
  const input = 'goose backend ip is 123 dot 45 dot 67 dot 89';
  const result = sanitizeAiOutput(input);

  assert.equal(result.text, '');
  assert.equal(result.analysis.reasons.includes('ip-disclosure'), true);
});

test('allows ctf ip example without bot/server disclosure framing', () => {
  const input = 'for this capture the flag, target is 10.10.14.22';
  const result = sanitizeAiOutput(input);

  assert.equal(result.text, input);
  assert.equal(result.analysis.reasons.includes('ip-disclosure'), false);
});

test('detects corrupted short-token noise output pattern', () => {
  const input = 'Gl Mc Mcgl Mc Mont Mr MrFrgl Mc Thomas gl玻 par Q glBr gl U Qinner McBr glAut Am SteAm Mc Ste青oublebon gl AutparAm甘 Mcste Mr Mr';
  const result = sanitizeAiOutput(input);

  assert.equal(looksLikeCorruptedModelOutput(input), true);
  assert.equal(result.text, '');
  assert.equal(result.analysis.reasons.includes('gibberish'), true);
});

test('detects mixed-script short-token corruption sample', () => {
  const input = 'Avbr黄 MrBrOp Mc Sk cam Q Aut McAut Aut Aut strAm Mr cent sn snBr sol';
  const result = sanitizeAiOutput(input);

  assert.equal(looksLikeCorruptedModelOutput(input), true);
  assert.equal(result.text, '');
  assert.equal(result.analysis.reasons.includes('gibberish'), true);
});

test('detects mixed-script grafted gibberish sample from production log', () => {
  const input = 'Max Ednew new ed home生物 new nationalnewroad home governmentnewchool masternew government家里 government commercial bi government important父 existing commercialnew complex existingnew government existing母new newnew government弟new government Min governmentAT mobile constructionroadAT劳 new母劳new Robertnewnewnew home Min Lanew生物new electronic home劳劳 whitenewnew劳new crow劳劳劳劳 homenew劳劳 Ed父 home bad劳劳 Richard master bi劳 bi new父 bi闹劳 home main劳 bi劳生物劳lets劳 bi binew主劳 Paul home bi newself new父 home劳劳home劳劳new劳new electronic劳 government Z生物劳security劳 home bad independnew government Ab劳 government劳 home businesses父劳父 government劳劳 home劳劳劳 government劳 government government劳 government劳 mat home劳 government electronic劳 government父劳 government electronic government劳 government electronic home home劳 independ governmentEd劳 government electronic independnewax劳 newsfr government home劳formation家里 government home';
  const result = sanitizeAiOutput(input);

  assert.equal(looksLikeCorruptedModelOutput(input), true);
  assert.equal(result.text, '');
  assert.equal(result.analysis.reasons.includes('gibberish'), true);
});

test('detects repeated mixed-script graft corruption sample from production log', () => {
  const input = 'Max Ednew new ed home生物 new nationalnewroad home governmentnewchool masternew government家里 government commercial bi government important父 existing commercialnew complex existingnew government existing母new newnew government弟new government Min governmentAT mobile constructionroadAT劳 new母劳new Robertnewnewnew home Min Lanew生物new electronic home劳劳 whitenewnew劳new crow劳劳劳劳 homenew劳劳 Ed父 home bad劳劳 Richard master bi劳 bi new父 bi闹劳 home main劳 bi劳生物劳lets劳 bi binew主劳 Paul home bi newself new父 home劳劳home劳劳new劳new electronic劳 government Z生物劳security劳 home bad independnew government Ab劳 government劳 home businesses父劳父 government劳劳 home劳劳劳 government劳 government government劳 government劳 government electronic劳 government父劳 government electronic government劳 government electronic home home劳 independ governmentEd劳 government electronic independnewax劳 newsfr government home劳formation家里 government home';
  const result = sanitizeAiOutput(input);

  assert.equal(looksLikeCorruptedModelOutput(input), true);
  assert.equal(result.text, '');
  assert.equal(result.analysis.reasons.includes('gibberish'), true);
});

test('allows top 5 list with emojis, short names, and explanations without false corruption', () => {
  const input = [
    'Here are the top 5 Roblox executors currently:',
    '1. ⚡ Wave — Great execution and custom environment.',
    '2. 🚀 Solara — Fast, lightweight, and very popular.',
    '3. 🛡️ Celery — Good stability for everyday scripts.',
    '4. 📱 Vega X — Solid mobile and PC multi-platform support.',
    '5. 🌐 Arceus X — Highly active Android and iOS executor.',
    'Let me know if you need help setting any of them up!',
  ].join('\n');

  const expected = [
    'Here are the top 5 Roblox executors currently:',
    '1. ⚡ Wave, Great execution and custom environment.',
    '2. 🚀 Solara, Fast, lightweight, and very popular.',
    '3. 🛡️ Celery, Good stability for everyday scripts.',
    '4. 📱 Vega X, Solid mobile and PC multi-platform support.',
    '5. 🌐 Arceus X, Highly active Android and iOS executor.',
    'Let me know if you need help setting any of them up!',
  ].join('\n');

  const result = sanitizeAiOutput(input);
  assert.equal(result.text, expected);
  assert.equal(result.analysis.reasons.length, 0);

  const lines = input.split('\n');
  const collapsed = collapseRepetitiveLines(lines);
  assert.deepEqual(collapsed, lines);
});

test('allows numbered lists with short platform tags without false short token alarm', () => {
  const input = [
    '1. Mac OS X (v14)',
    '2. iOS 17',
    '3. Win 11 PC',
    '4. APK v2',
    '5. Arch Linux',
  ].join('\n');

  const result = sanitizeAiOutput(input);
  assert.equal(result.text, input);
  assert.equal(result.analysis.reasons.includes('gibberish'), false);
});

test('detects no-response-needed markers in various formats', () => {
  assert.equal(looksLikeNoResponseNeeded('(no response needed)'), true);
  assert.equal(looksLikeNoResponseNeeded('[no response needed]'), true);
  assert.equal(looksLikeNoResponseNeeded('no response needed'), true);
  assert.equal(looksLikeNoResponseNeeded('(no response needed.)'), true);
  assert.equal(looksLikeNoResponseNeeded('(no reply needed)'), true);
  assert.equal(looksLikeNoResponseNeeded('[no reply needed]'), true);
  assert.equal(looksLikeNoResponseNeeded('no reply needed'), true);
  assert.equal(looksLikeNoResponseNeeded('(no response)'), true);
  assert.equal(looksLikeNoResponseNeeded('[no response]'), true);
  assert.equal(looksLikeNoResponseNeeded('no response'), true);
  assert.equal(looksLikeNoResponseNeeded('NO_RESPONSE'), true);
  assert.equal(looksLikeNoResponseNeeded('<no_response>'), true);
  assert.equal(looksLikeNoResponseNeeded('(silence)'), true);
  assert.equal(looksLikeNoResponseNeeded('[silence]'), true);
  assert.equal(looksLikeNoResponseNeeded('silence'), true);
  assert.equal(looksLikeNoResponseNeeded('(skip)'), true);
  assert.equal(looksLikeNoResponseNeeded('skip'), true);
  assert.equal(looksLikeNoResponseNeeded('none needed'), true);
  assert.equal(looksLikeNoResponseNeeded('(no action needed)'), true);

  // Normal sentences should not be detected as no-response-needed
  assert.equal(looksLikeNoResponseNeeded('there is no response from the server yet'), false);
  assert.equal(looksLikeNoResponseNeeded('i needed to check that for you'), false);
  assert.equal(looksLikeNoResponseNeeded('yo what is up bro'), false);
});

test('sanitizes no-response-needed to empty text with no-response-needed flag', () => {
  const result = sanitizeAiOutput('(no response needed)');
  assert.equal(result.text, '');
  assert.equal(result.analysis.flags.noResponseNeeded, true);
  assert.equal(result.analysis.reasons.includes('no-response-needed'), true);
});
