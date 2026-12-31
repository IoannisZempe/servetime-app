// Clean up recognized text for review. No photo access, recipe creation or scheduling here.
(function (scope) {
  'use strict';
  const weekday =
    '(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)';
  const month =
    /(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?/
      .source;
  const day = /\d{1,2}(?:st|nd|rd|th)?/.source;
  const writtenDate = String.raw`(?:${day} ${month}|${month} ${day})(?:,? \d{4})?`;
  const date = new RegExp(
    String.raw`^(?:for |date *: *)?(?:${weekday}[., ]*)?(?:today|tonight|tomorrow|\d{1,4}[-./]\d\d?(?:[-./]\d{1,4})?|${writtenDate})?$`,
    'i',
  );
  const section =
    /(?:(?:breakfast|lunch|dinner|supper|brunch)(?: menu)?|what[’']s for dinner\?|menu|appeti[sz]ers?|starters?|mains?|main courses?|entr[eé]es?|sides?|side dishes|desserts?|drinks?)/
      .source;
  // An unmarked word such as "Dinner" in "Dinner rolls" is part of the dish.
  const heading = new RegExp(
    String.raw`^(?:(?:${weekday}|today|tonight)(?:[’']s)? )?${section}(?:$| *[:|–—] *| - | (?=(?:at|by|for|serve|noon|midnight|tonight|tomorrow|today)\b|@|\d))`,
    'i',
  );
  const portions =
    /(?:^|\s+)\(?(?:(?:serves|servings|guests|people|for)\b *:? *\d{1,3}(?: (?:guests?|people|persons?|servings?))?|\d{1,3} (?:guests?|people|persons?|servings?))\)?$/i;
  const price =
    /(?: *[-–—]? *(?:[$£€¥]|USD|EUR|GBP) *\d+(?:[.,]\d{1,2})?| \d+(?:[.,]\d{1,2})? *(?:[$£€¥]|USD|EUR|GBP)| *(?:\.{2,}|…+) *\d+(?:[.,]\d{1,2})?| [-–—] *\d+[.,]\d{2})$/i;
  const marker = /(?:(?:serv(?:ed?|ing)(?: time)?|ready|time)\b *:? *)?(?:(?:at|by|around|for) |@ *)?/.source;
  const clock = /(\d{1,2}(?::\d{1,2})?(?: *o[’']?clock)?(?: *[ap]\.? *m\.?)?|noon|midnight)/.source;
  const first = new RegExp(`^(${marker})${clock}(?=$|[ ,:;|–—-])`, 'i');
  const last = new RegExp(`(?:^|[ ,;|–—-])(${marker})${clock}$`, 'i');
  const trim = (s) => s.replace(/^[ ,:;|–—-]+|[ ,:;|–—-]+$/g, '').trim();

  function explicitTime(raw, planner) {
    const value = raw.toLowerCase().replace(/ *o[’']?clock|\s|\./g, '');
    if (value === 'noon') return '12:00';
    if (value === 'midnight') return '00:00';
    // "7" and "7:30" on a handwritten note could mean morning or evening.
    if (/^(?:\d{1,2}|\d:\d\d)$/.test(value)) return null;
    return planner.parseClock(value);
  }

  function parse(text, planner, recipes) {
    const dishes = [];
    const notes = new Set();
    const times = new Set();
    const names = new Set(recipes.flatMap((r) => [r.name, ...(r.aliases || [])]).map((s) => s.toLowerCase()));
    const source = typeof text === 'string' ? text : '';
    const overflow = 'Some text did not fit. Check for missing dishes.';
    let remaining = 650;
    if (source.length > 12000) notes.add(overflow);

    function removeTime(line) {
      for (const pattern of [last, first]) {
        const match = pattern.exec(line);
        if (!match) continue;
        const [, prefix, raw] = match;
        const rest = trim(line.replace(pattern, ''));
        // Keep quantities, numbered dishes and names like "Midnight noodles".
        if (rest && !prefix && !/:|[ap]\.? *m/i.test(raw)) continue;
        if (/^(?:prep|start|cook|bake|preheat)(?: time| cooking| oven)?$/i.test(rest)) {
          notes.add('Only the serving time is used.');
          return '';
        }
        times.add(explicitTime(raw, planner));
        return /^(?:or|to)$/i.test(rest) ? '' : rest;
      }
      return line;
    }

    const lines = source.slice(0, 12000).split(/[\r\n•●▪◦☐☑✓✔]+/);
    if (source.length > 12000) lines.pop(); // Never suggest a dish that was cut off midway.
    for (const raw of lines) {
      let line = raw
        .replace(/[\u200B-\u200F\uFEFF]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/^(?:[-*–—]+ *|\[[ x]?\] *|\(?\d{1,2}[.)] *(?=\p{L}))/iu, '')
        .replace(/：/g, ':')
        .replace(/(\d) *: *(\d)/g, '$1:$2')
        .replace(/(\d)\.(\d\d)(?= *[ap]\.? *m\b)/i, '$1:$2')
        .replace(/[. …]+$/, '')
        .replace(price, '')
        .replace(/[. …]+$/, '');
      // Metadata may appear in either order, e.g. "Dinner for 4 at 7 PM".
      for (let pass = 0; line && pass < 3 && !names.has(line.toLowerCase()); pass++) {
        const before = line;
        line = trim(line.replace(heading, ''));
        if (!line) break;
        if (date.test(line)) {
          notes.add('Check the serving date.');
          line = '';
          break;
        }
        if (portions.test(line)) {
          notes.add('Check portions. Recipe quantities are unchanged.');
          line = trim(line.replace(portions, ''));
        }
        line = removeTime(line);
        if (line === before) break;
      }
      if (!line || !/\p{L}/u.test(line)) continue;
      if (remaining < 3) {
        notes.add(overflow);
        continue;
      }
      // A comma, "and" or "with" can be part of a name. Split only a fully recognized list.
      let labels = [line];
      if (!names.has(line.toLowerCase())) {
        const { entries } = planner.interpret(line, recipes);
        if (entries?.length && entries.every((item) => item.recipe))
          labels = entries.map((item) => item.label);
        else notes.add('Check unfamiliar dish names and cooking times.');
      }
      for (const label of labels) {
        const size = label.length + (dishes.length ? 2 : 0);
        if (size > remaining) {
          notes.add(overflow);
          continue;
        }
        remaining -= size;
        dishes.push(label);
      }
    }
    const time = times.size === 1 ? [...times][0] : null;
    if (times.size && !time) notes.add('Confirm the serving time using AM, PM or a 24-hour clock.');
    return { dishes, time, note: [...notes].join(' ') };
  }

  const api = { parse };
  if (typeof module === 'object') module.exports = api;
  else scope.MenuText = api;
})(globalThis);
