(function () {
  const paths = {
    camera:'<path d="M3 7h3l2-3h8l2 3h3a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/>',
    image:'<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1.5"/><path d="m3 17 5-5 4 4 4-5 5 5"/>',
    feedback:
      '<path d="M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7l-6 4v-4a3 3 0 0 1-2-3V7a3 3 0 0 1 3-3Z"/><path d="M8 9h8M8 13h5"/>',
    star: '<path d="m12 2.8 2.82 5.85 6.43.81-4.7 4.5 1.18 6.38L12 17.22l-5.73 3.12 1.18-6.38-4.7-4.5 6.43-.81Z"/>',
    mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6"/>',
    install: '<path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
    arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
    back: '<path d="M20 12H4m6-6-6 6 6 6"/>',
    planner:
      '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M7 14h2m3 0h1m3 0h1M7 17h1m4 0h1"/>',
    recipes:
      '<path d="M4.5 18V5a2.5 2.5 0 0 1 2.5-2.5h12.5V21H7a2.5 2.5 0 0 1 0-5h12.5M9 7h6m-6 4h3m-7 7h.01"/>',
    saved: '<path d="M6 4.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2V21l-6-4-6 4Z"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
    pencil:
      '<path d="m15.6 5.2 3.2 3.2M3 21l4.6-.9L20.3 7.4a2.3 2.3 0 0 0 0-3.3l-.4-.4a2.3 2.3 0 0 0-3.3 0L3.9 16.4 3 21Z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    play: '<path fill="currentColor" stroke="none" d="M6.3 4.3c0-1.6 1-2.1 2.3-1.3l12 7.7q1.6 1.3 0 2.6L8.6 21q-2.3 1.1-2.3-1.3Z"/>',
    timer: '<path d="M10 2h4m-2 0v3m6 2 1.8-1.8M12 13l3-4"/><circle cx="12" cy="13.5" r="8"/>',
    dish: '<path d="M2 18h20m-17 3h14M4 15a8 8 0 0 1 16 0ZM12 7V4m-1 0h2"/>',
    dots: '<g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.75"/><circle cx="12" cy="12" r="1.75"/><circle cx="19" cy="12" r="1.75"/></g>',
    oven: '<rect x="3.5" y="2.5" width="17" height="19" rx="2.5"/><path d="M4 8h16M8 5.4h.1m3.3 0h.1M7 11h10v7H7zm3 3h4"/>',
    stove: '<path d="M12 2c2 6-4 6-2 10 2-1 4-2 5-6 3 4 5 7 4 11a7.5 7.5 0 0 1-14-1C4 10 8 6 12 2Z"/>',
    prep: '<path d="m3 18 6-6 3 3-6 6-3-3ZM9 12l9-9q3-2 3 1c-.1 5-2.8 9.5-6.5 13.5L12 15M4 21l-2 1"/>',
    rest: '<path d="M4 8h14v6a6 6 0 0 1-6 6h-2a6 6 0 0 1-6-6ZM18 9h1a3 3 0 0 1 0 6h-1M7 2v3m4-3v3m4-3v3"/>',
    timeline: '<path d="M3 5h10M7 12h14M3 19h6" stroke-width="3.3"/>',
    list: '<path d="M8 5h13M8 12h13M8 19h13M3 5h.2M3 12h.2M3 19h.2" stroke-width="2.2"/>',
    tune: '<path d="M3 6h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="6" r="2.2"/><circle cx="15" cy="17" r="2.2"/>',
    check: '<path d="m4 12 5 5L20 6" stroke-width="2.3"/>',
    checkcircle: '<circle cx="12" cy="12" r="9.5"/><path d="m7.5 12 3 3 6-6"/>',
    trash: '<path d="M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3m-5 3v8m4-8v8"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.1"/>',
    spark: '<path d="m10 4 2.3 6.7L19 13l-6.7 2.3L10 22l-2.3-6.7L1 13l6.7-2.3ZM19 2v6m-3-3h6"/>',
    search: '<circle cx="10.4" cy="10.4" r="6.8"/><path d="m16 16 5 5"/>',
    bell: '<path d="M4 18h16l-2-3V9a6 6 0 1 0-12 0v6Zm6 3h4"/>',
    bellOff: '<path d="M4 18h13M6 15V9m2-5a6 6 0 0 1 10 5v5M10 21h4M3 3l18 18M4 18l2-3"/>',
    stop: '<rect fill="currentColor" x="5" y="5" height="14" width="14" rx="2"/>',
    refresh: '<path d="M20 5v6h-6m6 0A8 8 0 1 0 18 18"/>',
    flag: '<path d="M5 22V4c6-4 9 3 16-1v11c-7 4-10-3-16 1"/>',
    utensils: '<path d="M3.5 3v6a3 3 0 1 0 6 0V3m-3 0v18m13 0V3c-3 0-5 4-5 10h5"/>',
  };
  window.icon = (key, size = 20) =>
    '<svg class="icon" aria-hidden="true" focusable="false" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    (paths[key] || paths.dish) +
    '</svg>';
})();
