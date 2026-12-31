(function (scope) {
  'use strict';
  const ones =
    'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
      ' ',
    );
  const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty'];
  const numbers = new Map([
    ['a', 1],
    ['an', 1],
  ]);
  for (let i = 1; i <= 60; i++) {
    const word = i < 20 ? ones[i] : tens[Math.floor(i / 10)] + (i % 10 ? ' ' + ones[i % 10] : '');
    numbers.set(word, i);
    numbers.set(String(i), i);
  }
  function parseDelay(speech, running) {
    // Limit actions to explicit extensions. Never start, finish or shorten steps by voice.
    const text = speech
      .toLowerCase()
      .trim()
      .replace(/[-](?=[a-z])/g, ' ')
      .replace(/[.,!?]+$/, '')
      .replace(/\s+/g, ' ')
      .replace(/^please /, '')
      .replace(/ please$/, '');
    const before = text.match(
      /^(?:give|extend) (?:the )?(.+?) (?:by |another |an extra )?([a-z0-9]+(?: [a-z]+)?) (?:more )?(?:minutes?|mins?)$/,
    );
    const after = text.match(
      /^(?:add|give)(?: another| an extra)? ([a-z0-9]+(?: [a-z]+)?) (?:more )?(?:minutes?|mins?)(?: (?:to|for|on) (?:the )?(.+))?$/,
    );
    const amount = before?.[2] ?? after?.[1];
    let minutes = numbers.get(amount);
    let name = before?.[1] ?? after?.[2] ?? '';
    // A name can end in a word that the time expression captured, e.g. "herb chicken five".
    if (!minutes && before && amount.includes(' ')) {
      const [word, n] = amount.split(' ');
      name += ' ' + word;
      minutes = numbers.get(n);
    }
    if (!minutes || !running.length) return null;
    const words = (s) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(' ');
    const target = name.replace(/ timer$/, '');
    const matches =
      !target || target === 'timer'
        ? running
        : running.filter((q) => {
            const parts = words(q.dish);
            return words(target).every((x) => x && parts.includes(x));
          });
    return matches.length === 1 ? { id: matches[0].id, minutes } : null;
  }

  // Dictation often omits commas. Restore one only when a whole phrase
  // consists of known dishes and the speaker is already listing a menu.
  function mealText(text, planner, recipes) {
    if (text.includes(',') || !/\band\b/i.test(text)) return text;
    const entries = planner.interpret(text, recipes).entries || [];
    const names = new Set(recipes.flatMap((r) => [r.name.toLowerCase(), ...(r.aliases || [])]));
    for (const entry of entries) {
      if (entry.recipe) continue;
      const label = entry.label.toLowerCase();
      const first = [...names].filter(
        (name) => label.startsWith(name + ' ') && names.has(label.slice(name.length + 1)),
      );
      if (first.length === 1)
        text = text.replace(
          entry.label,
          () => entry.label.slice(0, first[0].length) + ',' + entry.label.slice(first[0].length),
        );
    }
    return text;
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
