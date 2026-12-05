/* Clarity Game — progress tracking and interactive reasoning challenges.
 * Challenges are generated from the current investigation's analysis, so the
 * exercises always reflect the case in front of the user. Progress (XP, rank,
 * streak, skill mastery, badges) is stored per browser in localStorage. */
(function (global) {
  const intel = global.ClarityIntelligence || (typeof require === 'function' ? require('./intelligence.js') : null);

  const PROGRESS_KEY = 'clarity-progress';

  const RANKS = [
    { level: 1, name: 'Observer', xp: 0 },
    { level: 2, name: 'Questioner', xp: 100 },
    { level: 3, name: 'Evidence Finder', xp: 250 },
    { level: 4, name: 'Analyst', xp: 450 },
    { level: 5, name: 'Investigator', xp: 700 },
    { level: 6, name: 'Case Breaker', xp: 1000 },
    { level: 7, name: 'Master Reasoner', xp: 1400 },
  ];

  const SKILLS = {
    evidence: 'Evidence',
    logic: 'Logic',
    bias: 'Bias awareness',
    questioning: 'Questioning',
  };

  const BADGES = [
    { id: 'first-answer', label: 'First Deduction', hint: 'Answer your first challenge', test: (p) => p.totalAnswered >= 1 },
    { id: 'sharp-eye', label: 'Sharp Eye', hint: 'Get 5 answers right', test: (p) => p.totalCorrect >= 5 },
    { id: 'hot-streak', label: 'Hot Streak', hint: '5 correct in a row', test: (p) => p.bestStreak >= 5 },
    { id: 'bias-spotter', label: 'Bias Spotter', hint: '3 bias challenges correct', test: (p) => (p.skills.bias.correct || 0) >= 3 },
    { id: 'evidence-hound', label: 'Evidence Hound', hint: '5 evidence challenges correct', test: (p) => (p.skills.evidence.correct || 0) >= 5 },
    { id: 'case-clear', label: 'Case Clearer', hint: 'Complete every challenge in a case', test: (p) => p.casesCleared >= 1 },
    { id: 'field-analyst', label: 'Field Analyst', hint: 'Reach rank 3', test: (p) => p.level >= 3 },
  ];

  // In-memory fallback so the engine is testable outside a browser.
  let memory = null;

  function blank() {
    return {
      xp: 0,
      level: 1,
      totalAnswered: 0,
      totalCorrect: 0,
      streak: 0,
      bestStreak: 0,
      casesCleared: 0,
      skills: {
        evidence: { answered: 0, correct: 0 },
        logic: { answered: 0, correct: 0 },
        bias: { answered: 0, correct: 0 },
        questioning: { answered: 0, correct: 0 },
      },
      badges: [],
      cases: {},
    };
  }

  function normalize(raw) {
    const p = blank();
    if (!raw || typeof raw !== 'object') return p;
    p.xp = Number(raw.xp) || 0;
    p.totalAnswered = Number(raw.totalAnswered) || 0;
    p.totalCorrect = Number(raw.totalCorrect) || 0;
    p.streak = Number(raw.streak) || 0;
    p.bestStreak = Number(raw.bestStreak) || 0;
    p.casesCleared = Number(raw.casesCleared) || 0;
    Object.keys(p.skills).forEach((key) => {
      const s = (raw.skills && raw.skills[key]) || {};
      p.skills[key] = { answered: Number(s.answered) || 0, correct: Number(s.correct) || 0 };
    });
    p.badges = Array.isArray(raw.badges) ? raw.badges.slice() : [];
    p.cases = raw.cases && typeof raw.cases === 'object' ? raw.cases : {};
    p.level = rankFor(p.xp).level;
    return p;
  }

  function load() {
    let raw = null;
    try {
      if (typeof localStorage !== 'undefined') {
        const stored = localStorage.getItem(PROGRESS_KEY);
        if (stored) raw = JSON.parse(stored);
      }
    } catch (e) {
      console.warn('Clarity: failed to load game progress', e);
    }
    if (!raw && memory) raw = JSON.parse(JSON.stringify(memory));
    return normalize(raw);
  }

  function save(progress) {
    const p = normalize(progress);
    memory = JSON.parse(JSON.stringify(p));
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
    } catch (e) {
      console.warn('Clarity: failed to save game progress', e);
    }
    return p;
  }

  function reset() {
    memory = blank();
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem(PROGRESS_KEY);
    } catch (e) {
      console.warn('Clarity: failed to reset game progress', e);
    }
  }

  function rankFor(xp) {
    let rank = RANKS[0];
    RANKS.forEach((r) => {
      if (xp >= r.xp) rank = r;
    });
    return rank;
  }

  function levelProgress(xp) {
    const rank = rankFor(xp);
    const next = RANKS.find((r) => r.xp > xp) || null;
    const current = xp - rank.xp;
    const needed = next ? next.xp - rank.xp : 0;
    return {
      level: rank.level,
      rank: rank.name,
      xp,
      current,
      needed,
      pct: next ? Math.max(0, Math.min(100, Math.round((current / needed) * 100))) : 100,
      next: next ? next.name : null,
    };
  }

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  function shuffle(list, seed) {
    const out = list.slice();
    let s = hash(String(seed)) || 1;
    const random = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  function truncate(str, max) {
    const value = String(str ?? '');
    return value.length > max ? value.slice(0, max - 1).trim() + '…' : value;
  }

  function uniq(items) {
    const seen = new Set();
    return items.filter((item) => {
      const key = String(item ?? '').trim();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function finalize(draft, investigationId) {
    const options = uniq([draft.correct, ...(draft.distractors || [])]).slice(0, 4);
    if (options.length < 2) return null;
    const id = investigationId + ':' + draft.key;
    const shuffled = shuffle(options, id);
    return {
      id,
      key: draft.key,
      skill: draft.skill,
      prompt: draft.prompt,
      options: shuffled,
      answerIndex: shuffled.indexOf(draft.correct),
      explanation: draft.explanation,
      xp: 10,
    };
  }

  function labelEvidence(e) {
    return `${e.title} (${e.kind || 'evidence'}, ${String(e.strength || 'unrated').toLowerCase()})`;
  }

  function dataChallenges(inv, analysis, kid) {
    const a = analysis;
    const drafts = [];
    const evidence = inv.evidence || [];

    // 1. Strongest evidence
    if (evidence.length >= 2) {
      const ranked = evidence
        .map((e) => ({ e, q: intel.evidenceQuality(e) }))
        .sort((x, y) => y.q - x.q || String(x.e.title).localeCompare(String(y.e.title)));
      const best = ranked[0].e;
      const others = evidence.filter((e) => e.id !== best.id).slice(0, 3);
      drafts.push({
        key: 'strongest-evidence',
        skill: 'evidence',
        prompt: kid ? 'Which clue is the strongest?' : 'Which piece of evidence should carry the most weight?',
        correct: labelEvidence(best),
        distractors: others.map(labelEvidence),
        explanation: `"${best.title}" rates highest for reliability. Independent, checkable sources — records, documents, footage and physical findings — outrank memory, hearsay and opinion.`,
      });
    }

    // 2. Assumption vs confirmed fact
    const assumptions = (a.classified.assumptions || []).filter((x) => x.type !== 'ruled-out');
    const facts = a.classified.confirmedFacts || [];
    if (assumptions.length && facts.length >= 2) {
      const assumption = assumptions[0].text;
      const distractors = facts.map((f) => f.text).filter((t) => t !== assumption).slice(0, 3);
      if (distractors.length >= 2) {
        drafts.push({
          key: 'assumption-check',
          skill: 'logic',
          prompt: kid ? 'Which one is a guess dressed up as a fact?' : 'Which of these is an assumption rather than a confirmed fact?',
          correct: assumption,
          distractors,
          explanation: 'That claim is treated as established without an independent, checkable source. Flag assumptions so they can be tested instead of quietly shaping the conclusion.',
        });
      }
    }

    // 3. Contradiction recognition
    if (a.contradictions.length) {
      const contradiction = a.contradictions[0].text;
      const distractors = facts.map((f) => f.text).filter((t) => t !== contradiction).slice(0, 3);
      if (distractors.length >= 2) {
        drafts.push({
          key: 'contradiction-check',
          skill: 'logic',
          prompt: kid ? 'Which one is a clash the engine spotted?' : 'Which of these does the engine flag as a possible contradiction?',
          correct: contradiction,
          distractors,
          explanation: 'A contradiction is not proof of deception. It marks where two accounts cannot both be true, so one must be checked or resolved.',
        });
      }
    }

    // 4. Unsourced timeline event
    const events = inv.events || [];
    const unsourced = events.filter((ev) => !String(ev.source || '').trim() || /unknown|unspecified/i.test(ev.source));
    const sourced = events.filter((ev) => !unsourced.includes(ev));
    if (unsourced.length && sourced.length) {
      const ev = unsourced[0];
      drafts.push({
        key: 'unsourced-event',
        skill: 'evidence',
        prompt: kid ? 'Which event has no source yet?' : 'Which timeline event lacks a recorded source?',
        correct: `${ev.time}: ${ev.description}`,
        distractors: sourced.slice(0, 3).map((e) => `${e.time}: ${e.description}`),
        explanation: 'An unsourced event may be an assumption dressed as a fact. Trace where it came from or label it as unverified.',
      });
    }

    // 5. Falsification of the leading explanation
    const top = a.mostLikely;
    if (top) {
      const short = truncate(top.text, 70);
      drafts.push({
        key: 'weaken-leader',
        skill: 'questioning',
        prompt: kid ? 'What would most weaken the leading idea?' : 'What would most weaken the leading explanation?',
        correct: `Evidence that directly contradicts "${short}"`,
        distractors: [
          `More evidence that supports "${short}"`,
          'Someone agreeing with the leading explanation',
          'Recording the same observation a second time',
        ],
        explanation: `To test "${short}", look for the evidence that would prove it wrong. ${a.changeItems[0] || ''}`.trim(),
      });
    }

    // 6. Bias recognition
    if (a.biases.length) {
      const bias = a.biases[0];
      const others = ['Hindsight bias', 'Anchoring bias', 'Availability bias', 'Groupthink'].filter((x) => x !== bias.type);
      drafts.push({
        key: 'bias-risk',
        skill: 'bias',
        prompt: kid ? 'Which thinking trap does the engine warn about?' : 'Which reasoning risk does the engine detect in this case?',
        correct: bias.type,
        distractors: others.slice(0, 3),
        explanation: `${bias.detail} Name the risk, then deliberately look for evidence that cuts against the leading explanation.`,
      });
    }

    // 7. Distinguishing close explanations
    if (a.evaluated.length >= 2 && a.evaluated[0].confidence - a.evaluated[1].confidence < 15 && a.questions.length) {
      drafts.push({
        key: 'distinguish',
        skill: 'questioning',
        prompt: kid ? 'Which question helps choose between the ideas?' : 'Which question would best separate the leading explanations?',
        correct: a.questions[0].text,
        distractors: [
          'Which explanation sounds the most convincing?',
          'What did most people assume happened?',
          'Can we stop once one explanation fits?',
        ],
        explanation: 'A useful question produces evidence that distinguishes between explanations, rather than more reasons to believe the favourite.',
      });
    }

    return drafts;
  }

  function conceptChallenges() {
    return [
      {
        key: 'concept-confidence',
        skill: 'logic',
        prompt: 'In Clarity, an explanation at 72% confidence means…',
        correct: 'The evidence supports it, but it is still not proof',
        distractors: ['It is exactly 72% likely to be true', '72% of people agree with it', 'It can be treated as confirmed'],
        explanation: 'Confidence measures how well the evidence supports an explanation — not a guarantee. It stays provisional.',
      },
      {
        key: 'concept-assumption',
        skill: 'logic',
        prompt: 'What turns an observation into an assumption?',
        correct: 'Adding an explanation the evidence does not show',
        distractors: ['Writing it down', 'Recording where it came from', 'Checking it twice'],
        explanation: 'Observations describe what was seen or recorded. Assumptions add meaning the evidence has not established.',
      },
      {
        key: 'concept-source',
        skill: 'evidence',
        prompt: 'What makes a claim verifiable?',
        correct: 'An independent source that can be checked',
        distractors: ['Confident repetition', 'Agreement from the person making it', 'It appearing in the timeline'],
        explanation: 'Verification needs a source outside the claim itself — a record, document, footage, or independent witness.',
      },
      {
        key: 'concept-alternative',
        skill: 'bias',
        prompt: 'Why keep at least one competing explanation?',
        correct: 'It guards against confirmation bias',
        distractors: ['It makes the report longer', 'It guarantees the right answer', 'It removes the need for evidence'],
        explanation: 'A live alternative keeps you testing the favourite instead of collecting reasons to believe it.',
      },
      {
        key: 'concept-falsify',
        skill: 'questioning',
        prompt: 'What is the best test of an explanation?',
        correct: 'Look for evidence that could prove it wrong',
        distractors: ['Collect more evidence that supports it', 'Ask someone to agree with it', 'Repeat it until it feels certain'],
        explanation: 'An explanation that cannot be falsified cannot be tested. Seek the observation that would rule it out.',
      },
      {
        key: 'concept-contradiction',
        skill: 'logic',
        prompt: 'You find two accounts that cannot both be true. What next?',
        correct: 'Record the conflict and look for a way to resolve it',
        distractors: ['Ignore it because the leading theory still fits', 'Delete the account that disagrees', 'Average the two accounts together'],
        explanation: 'Contradictions are useful pressure points. Resolving one usually improves the whole analysis.',
      },
    ];
  }

  function generateChallenges(investigation, analysis, mode) {
    if (!investigation) return [];
    const a = analysis || intel.analyze(investigation, mode);
    const drafts = [...dataChallenges(investigation, a, mode === 'kids'), ...conceptChallenges()];
    const out = [];
    const seen = new Set();
    for (const draft of drafts) {
      if (seen.has(draft.key)) continue;
      const challenge = finalize(draft, investigation.id || 'case');
      if (!challenge) continue;
      seen.add(draft.key);
      out.push(challenge);
      if (out.length >= 6) break;
    }
    return out;
  }

  function answer(investigationId, challenge, selectedIndex, totalChallenges) {
    const p = load();
    if (!p.cases[investigationId]) p.cases[investigationId] = { answered: {}, correct: 0, cleared: false };
    const rec = p.cases[investigationId];
    if (!rec.answered) rec.answered = {};

    if (rec.answered[challenge.id]) {
      return {
        already: true,
        correct: !!rec.answered[challenge.id].correct,
        selected: rec.answered[challenge.id].selected,
        correctIndex: challenge.answerIndex,
        xpAwarded: 0,
        progress: p,
        newBadges: [],
        levelUp: false,
        cleared: !!rec.cleared,
      };
    }

    const levelBefore = rankFor(p.xp).level;
    const correct = Number(selectedIndex) === challenge.answerIndex;
    let xpAwarded = 0;

    p.totalAnswered += 1;
    const skill = p.skills[challenge.skill] || (p.skills[challenge.skill] = { answered: 0, correct: 0 });
    skill.answered += 1;

    if (correct) {
      p.totalCorrect += 1;
      p.streak += 1;
      p.bestStreak = Math.max(p.bestStreak, p.streak);
      skill.correct += 1;
      xpAwarded = challenge.xp + Math.min(p.streak, 5) * 2;
      p.xp += xpAwarded;
    } else {
      p.streak = 0;
    }

    rec.answered[challenge.id] = { correct, selected: Number(selectedIndex) };
    if (correct) rec.correct = (rec.correct || 0) + 1;

    const answeredCount = Object.keys(rec.answered).length;
    if (totalChallenges && answeredCount >= totalChallenges && !rec.cleared) {
      rec.cleared = true;
      p.casesCleared += 1;
    }

    p.level = rankFor(p.xp).level;
    const newBadges = BADGES.filter((b) => !p.badges.includes(b.id) && b.test(p));
    newBadges.forEach((b) => p.badges.push(b.id));

    const saved = save(p);
    return {
      already: false,
      correct,
      selected: Number(selectedIndex),
      correctIndex: challenge.answerIndex,
      xpAwarded,
      progress: saved,
      newBadges,
      levelUp: saved.level > levelBefore,
      cleared: !!rec.cleared,
    };
  }

  function caseStats(progress, investigationId, total) {
    const rec = (progress.cases && progress.cases[investigationId]) || { answered: {} };
    const answered = Object.keys(rec.answered || {}).length;
    const correct = Object.values(rec.answered || {}).filter((x) => x && x.correct).length;
    return {
      answered,
      correct,
      total,
      accuracy: answered ? Math.round((correct / answered) * 100) : 0,
      cleared: !!rec.cleared,
    };
  }

  const api = {
    RANKS,
    SKILLS,
    BADGES,
    load,
    save,
    reset,
    rankFor,
    levelProgress,
    generateChallenges,
    answer,
    caseStats,
    shuffle,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.ClarityGame = api;
}(typeof window !== 'undefined' ? window : globalThis));
