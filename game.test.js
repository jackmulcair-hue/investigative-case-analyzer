/* Clarity game-layer tests. Run with: node --test game.test.js */
const test = require('node:test');
const assert = require('node:assert/strict');
const intel = require('./intelligence.js');
const game = require('./game.js');

const investigation = {
  id: 'inv-test',
  evidence: [
    { id: 'e1', title: 'CCTV footage', kind: 'Video', strength: 'Strong', detail: 'Shows the door opening at 14:07' },
    { id: 'e2', title: 'Witness memory', kind: 'Statement', strength: 'Weak', detail: 'Recalls a noise near the door' },
    { id: 'e3', title: 'Access log', kind: 'Record', strength: 'Moderate', detail: 'Records a keycard entry at 14:08' },
  ],
  events: [
    { id: 'ev1', time: '14:07', description: 'Door opened', source: 'CCTV', verified: true },
    { id: 'ev2', time: '14:10', description: 'Someone left the room', source: '', verified: false },
  ],
  people: [{ name: 'Alex', role: 'staff', note: '' }],
  hypotheses: [
    { id: 'h1', text: 'Alex left through the side door', supports: ['e1'], contradicts: [] },
    { id: 'h2', text: 'Alex never entered the room', supports: [], contradicts: ['e1'] },
  ],
  knownFacts: [{ text: 'The side door was unlocked', source: 'access log' }],
  statements: [],
  unknowns: [],
  ruledOut: [],
};

const analysis = intel.analyze(investigation, 'professional');
const challenges = game.generateChallenges(investigation, analysis, 'professional');

test('generateChallenges produces a capped, deterministic set', () => {
  assert.ok(challenges.length >= 4 && challenges.length <= 6);
  const again = game.generateChallenges(investigation, analysis, 'professional');
  assert.deepEqual(again.map((c) => c.id), challenges.map((c) => c.id));
  assert.deepEqual(again.map((c) => c.options), challenges.map((c) => c.options));
  challenges.forEach((c) => {
    assert.ok(c.options.length >= 2 && c.options.length <= 4);
    assert.ok(c.answerIndex >= 0 && c.answerIndex < c.options.length);
    assert.ok(c.explanation.length > 10);
    assert.ok(game.SKILLS[c.skill]);
  });
});

test('strongest evidence challenge points at the best-sourced item', () => {
  const challenge = challenges.find((c) => c.key === 'strongest-evidence');
  assert.ok(challenge);
  assert.match(challenge.options[challenge.answerIndex], /CCTV footage/);
});

test('unsourced timeline event is identified', () => {
  const challenge = challenges.find((c) => c.key === 'unsourced-event');
  assert.ok(challenge);
  assert.match(challenge.options[challenge.answerIndex], /14:10/);
});

test('empty cases still offer concept challenges', () => {
  const empty = { id: 'inv-empty' };
  const list = game.generateChallenges(empty, intel.analyze(empty), 'kids');
  assert.ok(list.length >= 5);
  assert.ok(list.some((c) => c.key === 'concept-confidence'));
});

test('levelProgress maps XP to detective ranks', () => {
  assert.equal(game.rankFor(0).name, 'Observer');
  assert.equal(game.levelProgress(0).pct, 0);
  const mid = game.levelProgress(160);
  assert.equal(mid.level, 2);
  assert.equal(mid.rank, 'Questioner');
  assert.ok(mid.pct >= 0 && mid.pct <= 100);
  assert.equal(game.levelProgress(5000).pct, 100);
  assert.equal(game.levelProgress(5000).next, null);
});

test('correct answers award XP and update skill mastery', () => {
  game.reset();
  const challenge = challenges[0];
  const result = game.answer('inv-test', challenge, challenge.answerIndex, challenges.length);
  assert.equal(result.correct, true);
  assert.ok(result.xpAwarded >= 10);
  assert.equal(result.progress.totalAnswered, 1);
  assert.equal(result.progress.totalCorrect, 1);
  assert.equal(result.progress.streak, 1);
  assert.equal(result.progress.skills[challenge.skill].correct, 1);
  assert.ok(result.progress.badges.includes('first-answer'));
});

test('wrong answers break the streak and award no XP', () => {
  game.reset();
  const first = challenges[0];
  game.answer('inv-test', first, first.answerIndex, challenges.length);

  const second = challenges[1];
  const wrongIndex = (second.answerIndex + 1) % second.options.length;
  const result = game.answer('inv-test', second, wrongIndex, challenges.length);
  assert.equal(result.correct, false);
  assert.equal(result.xpAwarded, 0);
  assert.equal(result.progress.streak, 0);
  assert.equal(result.progress.bestStreak, 1);
  assert.equal(result.selected, wrongIndex);
  assert.equal(result.correctIndex, second.answerIndex);
});

test('re-answering the same challenge never awards XP twice', () => {
  game.reset();
  const challenge = challenges[0];
  const first = game.answer('inv-test', challenge, challenge.answerIndex, challenges.length);
  const again = game.answer('inv-test', challenge, challenge.answerIndex, challenges.length);
  assert.equal(again.already, true);
  assert.equal(again.xpAwarded, 0);
  assert.equal(again.progress.xp, first.progress.xp);
  assert.equal(again.progress.totalAnswered, 1);
});

test('completing every challenge clears the case', () => {
  game.reset();
  let last = null;
  challenges.forEach((challenge) => {
    last = game.answer('inv-test', challenge, challenge.answerIndex, challenges.length);
  });
  const stats = game.caseStats(last.progress, 'inv-test', challenges.length);
  assert.equal(stats.answered, challenges.length);
  assert.equal(stats.correct, challenges.length);
  assert.equal(stats.accuracy, 100);
  assert.equal(last.progress.casesCleared, 1);
  assert.equal(last.cleared, true);
  assert.ok(last.progress.badges.includes('case-clear'));
});

test('detective progress is saved beside investigative findings', () => {
  const store = {};
  global.localStorage = {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null),
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
  };
  try {
    const storage = require('./storage.js');
    const inv = storage.createInvestigation('Persistence check', 'Other');
    game.reset();
    const challenge = challenges[0];
    game.answer(inv.id, challenge, challenge.answerIndex, challenges.length);

    assert.ok(store['clarity-investigations'], 'findings are stored');
    const saved = JSON.parse(store['clarity-progress']);
    assert.ok(saved.xp > 0);
    assert.equal(saved.level, 1);
    assert.ok(saved.badges.includes('first-answer'));
    assert.equal(intel.loadProgress().xp, saved.xp);
  } finally {
    delete global.localStorage;
  }
});
