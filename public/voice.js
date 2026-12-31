(function (scope) {
  'use strict';
  const ones =
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
      ' ',
    );
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const numbers = new Map([
    ['a', 1],
    ['an', 1],
  ]);
  function under100(i) {
    return i < 20 ? ones[i] : tens[Math.floor(i / 10)] + (i % 10 ? ' ' + ones[i % 10] : '');
  }
  for (let i = 1; i <= 180; i++) {
    numbers.set(String(i), i);
    if (i < 100) numbers.set(under100(i), i);
    else {
      const ending = i === 100 ? '' : ' ' + under100(i - 100);
      for (const prefix of ['one hundred', 'a hundred']) {
        numbers.set(prefix + ending, i);
        if (ending) numbers.set(prefix + ' and' + ending, i);
      }
    }
  }
  const builtins = typeof module === 'object' ? require('./dishes.js') : null;
  const normal = (text) =>
    text
      .toLowerCase()
      .replace(/[^\p{L}\d]+/gu, ' ')
      .trim();
  function parseDelay(speech, running, recipes = builtins || scope.Recipes || []) {
    // Limit actions to explicit extensions. Never start, finish or shorten steps by voice.
    const text = speech
      .toLowerCase()
      .trim()
      .replace(/([a-z])-(?=[a-z])/g, '$1 ')
      .replace(/[.,!?]+$/, '')
      .replace(/\s+/g, ' ')
      .replace(/^please /, '')
      .replace(/ please$/, '');
    const amountFirst = text.match(
      /^(?:add|give)(?: another| an extra)? (.+?) (?:more )?(?:minutes?|mins?)(?: (?:to|for|on) (?:the )?(.+))?$/,
    );
    let minutes = numbers.get(amountFirst?.[1]);
    let name = amountFirst?.[2] || '';
    if (!minutes) {
      const dishFirst = text.match(/^(?:give|extend) (?:the )?(.+?) (?:more )?(?:minutes?|mins?)$/);
      if (!dishFirst) return null;
      const parts = dishFirst[1].split(' ');
      // Try the longest valid number phrase first ("one hundred and twenty five").
      for (let i = Math.max(1, parts.length - 5); i < parts.length; i++) {
        minutes = numbers.get(parts.slice(i).join(' '));
        if (minutes) {
          name = parts
            .slice(0, i)
            .join(' ')
            .replace(/ (?:by|another|an extra)$/, '');
          break;
        }
      }
    }
    if (!minutes || !running.length) return null;
    const target = normal(name).replace(/ timer$/, '');
    if (name && !target) return null;
    const matches =
      !target || target === 'timer'
        ? running
        : running.filter((q) => {
            const parts = normal(q.dish).split(' ');
            if (target.split(' ').every((word) => parts.includes(word))) return true;
            const source = recipes.find((r) =>
              q.recipeId ? r.id === q.recipeId : normal(r.name) === normal(q.dish),
            );
            return [q.aliases, source?.aliases].some((aliases) =>
              aliases?.some((alias) => normal(alias) === target),
            );
          });
    return matches.length === 1 ? { id: matches[0].id, minutes } : null;
  }

  // Dictation often omits commas. Only rewrite a phrase when the entire
  // sequence resolves, preserving known multi-word names and unknown dishes.
  function mealText(text, planner, recipes) {
    const { entries, menu } = planner.interpret(text, recipes);
    if (!menu || entries.every((e) => e.recipe)) return text;
    const names = new Set(recipes.flatMap((r) => [r.name, ...(r.aliases || [])]).map(normal));
    let maxWords = 1;
    for (const name of names) maxWords = Math.max(maxWords, name.split(' ').length);
    const repaired = menu
      .split(/([,;+])/)
      .map((phrase) => {
        const words = phrase.trim().split(/\s+/);
        const dishes = [];
        let i = 0;
        while (i < words.length) {
          if (i > 0 && /^(?:and|with|plus|&)$/i.test(words[i])) i++;
          let end = Math.min(words.length, i + maxWords);
          while (end > i && !names.has(normal(words.slice(i, end).join(' ')))) end--;
          if (end === i) return phrase;
          dishes.push(words.slice(i, end).join(' '));
          i = end;
        }
        // "Chicken salad" by itself might be a single, unfamiliar dish.
        if (dishes.length < 2 || (dishes.length === 2 && !/[,;+&]|\b(?:and|plus|with)\b/i.test(menu)))
          return phrase;
        return phrase.replace(phrase.trim(), () => dishes.join(', '));
      })
      .join('');
    return repaired === menu ? text : text.replace(/\s+/g, ' ').replace(menu, () => repaired);
  }

  function listen(cooking, onSpeech, onState) {
    const Recognition = scope.SpeechRecognition || scope.webkitSpeechRecognition;
    const speech = new Recognition();
    speech.lang = 'en-US';
    speech.interimResults = false;
    speech.continuous = cooking;
    let stopped = false;
    function done(message) {
      if (stopped) return;
      stopped = true;
      onState(message);
    }
    speech.onresult = (e) => {
      if (stopped) return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const result = e.results[i];
        if (!result.isFinal) continue;
        onSpeech(result[0].transcript.trim());
        if (!cooking) {
          done();
          speech.stop();
          break;
        }
      }
    };
    speech.onerror = (e) =>
      done(
        e.error === 'not-allowed' || e.error === 'service-not-allowed'
          ? 'Microphone access is off. You can still type or tap.'
          : e.error === 'network'
            ? 'Voice needs a working internet connection in this browser.'
            : 'Listening stopped. Tap the microphone to try again.',
      );
    speech.onend = () => done(cooking ? 'Voice control stopped.' : '');
    speech.start();
    return () => {
      done();
      speech.abort();
    };
  }
  const api = {
    parseDelay,
    mealText,
    listen,
    available: !!(scope.SpeechRecognition || scope.webkitSpeechRecognition),
  };
  if (typeof module === 'object') module.exports = api;
  else scope.Voice = api;
})(globalThis);
