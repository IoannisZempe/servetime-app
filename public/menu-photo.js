// Camera photos, previews and recognition stay on this device. The worker is
// dedicated to one scan and is terminated on cancel, replacement or completion.
(() => {
  'use strict';
  function show({ dialog, modal, icon, clock, recipes, entry, confirm }) {
    const mobile = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
    const canCapture = mobile || !!navigator.mediaDevices?.getUserMedia;
    modal(
      'Scan a menu',
      `<section id="menu-scan">
      <div id="photo-start">
        <p>Photograph your handwritten list or choose a saved photo. For best results, write one dish per line in clear English.</p>
        <div class="paper-example" aria-hidden="true">
          <div class="paper-lines"><span>Chicken</span><span>Roast potatoes</span><span>Vegetables</span></div>
          <div class="viewfinder"><i></i><i></i><i></i><i></i></div>
        </div>
      </div>
      <div id="photo-preview" hidden>
        <button type="button" class="photo-zoom" aria-label="Enlarge menu photo" aria-expanded="false"><canvas id="photo-canvas"></canvas></button>
        <div class="photo-tools">
          <button type="button" class="textbtn" id="photo-rotate">${icon('refresh', 17)}Rotate</button>
          <button type="button" class="textbtn" id="photo-change">${icon('camera', 17)}Change photo</button>
        </div>
      </div>
      <div id="camera-view" hidden>
        <video playsinline muted aria-label="Menu camera preview"></video>
        <div class="photo-tools">
          <button type="button" class="textbtn" id="camera-cancel">Cancel</button>
          <button type="button" class="btn mainbtn" id="camera-snap" disabled>${icon('camera', 20)}Capture</button>
        </div>
      </div>
      <div id="photo-choices">
        ${canCapture ? `<button type="button" class="btn mainbtn" id="photo-camera">${icon('camera', 20)}Take photo</button>` : ''}
        <button type="button" class="btn ${canCapture ? '' : 'mainbtn'}" id="photo-gallery">${icon('image', 20)}Choose photo</button>
      </div>
      <input id="camera-file" type="file" accept="image/*" capture="environment" hidden>
      <input id="gallery-file" type="file" accept="image/*" hidden>
      <p class="photo-privacy">Your photo stays on this device. The first scan downloads a reader (about 16–28 MB). <a href="/privacy.html" target="_blank" rel="noopener">Privacy</a></p>
      <div class="scan-progress" hidden><progress aria-label="Reading menu"></progress>
        <button type="button" class="textbtn" id="type-menu">Enter by hand</button>
      </div>
      <p id="photo-status" role="status" hidden></p>
      <form data-form="photo" id="photo-review" hidden>
        <label class="field">Dishes <span>One per line</span><textarea rows="4" id="photo-dishes" maxlength="650" placeholder="Enter your dishes" required></textarea></label>
        <div class="field-pair">
          <label class="field">Serve on<input type="date" id="photo-date" min="${clock.dateVal(clock.now())}" value="${entry.date}" required></label>
          <label class="field">Serve at<input type="time" id="photo-time" value="${entry.time}" required></label>
        </div>
        <p id="photo-error" class="error" role="alert" hidden></p>
        <button type="submit" class="btn mainbtn">Plan my cooking ${icon('arrow', 20)}</button>
      </form>
    </section>`,
    );
    const $ = (selector) => dialog.querySelector(selector);
    const panel = $('#menu-scan'),
      canvas = $('#photo-canvas'),
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    const area = $('#photo-dishes'),
      date = $('#photo-date'),
      time = $('#photo-time'),
      review = $('#photo-review');
    const status = $('#photo-status'),
      start = $('#photo-start'),
      preview = $('#photo-preview'),
      choices = $('#photo-choices'),
      busy = $('.scan-progress');
    const zoom = $('.photo-zoom'),
      privacy = $('.photo-privacy');
    let generation = 0,
      worker,
      timeout,
      dateTouched = !!entry.dateTouched;
    const camera = $('#camera-view'),
      video = $('#camera-view video'),
      snap = $('#camera-snap');
    function stop() {
      video.srcObject?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
      snap.disabled = true;
      camera.hidden = true;
      generation++;
      worker?.terminate();
      worker = null;
      clearTimeout(timeout);
    }
    function clear() {
      stop();
      canvas.width = canvas.height = 1;
      area.value = '';
      review.hidden = busy.hidden = preview.hidden = status.hidden = true;
      start.hidden = choices.hidden = privacy.hidden = false;
      zoom.setAttribute('aria-expanded', 'false');
      $('#photo-error').hidden = true;
    }
    function statusText(text) {
      status.textContent = text;
      status.hidden = !text;
    }
    function dateForTime() {
      const target = clock.targetFor(time.value);
      if (!dateTouched && target != null) date.value = clock.dateVal(target);
    }
    date.oninput = () => {
      dateTouched = true;
    };
    time.oninput = dateForTime;
    function finish(result, reason) {
      stop();
      busy.hidden = true;
      const parsed = MenuText.parse(result?.text || '', clock, recipes);
      area.value = parsed.dishes.join('\n');
      time.value = parsed.time || entry.time;
      date.value = entry.date;
      if (parsed.time) dateForTime();
      const summary = parsed.dishes.length
        ? result?.uncertain
          ? 'Some writing was hard to read. Check for missing dishes and confirm the time.'
          : 'Check each dish and the serving time before planning.'
        : 'No dishes were clear. Try another photo or enter them below.';
      statusText(
        reason ||
          [summary, parsed.note, result?.truncated ? 'Only the first 32 lines were read.' : '']
            .filter(Boolean)
            .join(' '),
      );
      review.hidden = false;
      $('#photo-error').hidden = true;
      dialog.scrollTop = 0;
    }
    function read() {
      stop();
      const job = generation;
      review.hidden = choices.hidden = start.hidden = privacy.hidden = true;
      preview.hidden = busy.hidden = false;
      zoom.setAttribute('aria-expanded', 'false');
      statusText('Preparing your photo…');
      const fallback = () => {
        if (generation === job)
          finish(
            null,
            navigator.onLine
              ? 'The reader couldn’t start. Enter the dishes below or try another photo.'
              : 'Go online to load the reader, or enter your dishes below.',
          );
      };
      try {
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        worker = new Worker('/menu-reader.js');
        worker.onmessage = ({ data }) => {
          if (job !== generation) return;
          if (data.message) statusText(data.message);
          else if (data.result) finish(data.result);
          else fallback();
        };
        worker.onerror = fallback;
        worker.onmessageerror = fallback;
        timeout = setTimeout(fallback, 90000);
        worker.postMessage(data, [data.data.buffer]);
      } catch {
        fallback();
      }
    }
    function prepare(source, w, h) {
      if (!w || !h || w * h > 80000000) throw Error('Size');
      const ratio = Math.min(1, 1800 / Math.max(w, h));
      canvas.width = Math.max(1, Math.round(w * ratio));
      canvas.height = Math.max(1, Math.round(h * ratio));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      read();
    }
    async function openCamera() {
      clear();
      const job = generation;
      camera.hidden = false;
      start.hidden = choices.hidden = true;
      statusText('Allow camera access to photograph your menu.');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1920 }, height: { ideal: 1080 } },
          audio: false,
        });
        if (job !== generation) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = stream;
        stream.getVideoTracks()[0].onended = () => {
          if (job === generation) unavailable();
        };
        await video.play();
        if (job !== generation) return;
        statusText('Fit the full menu in the frame and hold it steady.');
        snap.disabled = false;
        snap.focus();
      } catch {
        if (generation === job) unavailable();
      }
    }
    function unavailable() {
      clear();
      statusText('Camera unavailable. Check your camera permission or choose a saved photo.');
    }
    snap.onclick = () => {
      try {
        prepare(video, video.videoWidth, video.videoHeight);
      } catch {
        unavailable();
      }
    };
    $('#camera-cancel').onclick = () => {
      clear();
      $('#photo-camera').focus();
    };
    const closeCamera = () => {
      if (!camera.hidden) clear();
    };
    window.addEventListener('pagehide', closeCamera);
    async function select(e) {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      clear();
      const job = generation;
      if (file.size > 25 * 1024 * 1024 || !file.size || /svg/i.test(file.type))
        return statusText('Choose a photo up to 25 MB, such as a JPEG or PNG.');
      statusText('Opening your photo…');
      const image = new Image(),
        url = URL.createObjectURL(file);
      try {
        image.src = url;
        await image.decode();
        if (generation !== job) return;
        prepare(image, image.naturalWidth, image.naturalHeight);
      } catch {
        if (generation === job)
          statusText('That photo couldn’t be opened. Try a JPEG or PNG, or take another photo.');
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (canCapture) $('#photo-camera').onclick = mobile ? () => $('#camera-file').click() : openCamera;
    $('#photo-gallery').onclick = () => $('#gallery-file').click();
    $('#camera-file').onchange = $('#gallery-file').onchange = select;
    $('#photo-change').onclick = () => {
      clear();
      dialog.scrollTop = 0;
      $('#photo-gallery').focus({ preventScroll: true });
    };
    $('#type-menu').onclick = () => {
      finish(null, 'Type one dish per line using the photo as a guide.');
      area.focus();
    };
    zoom.onclick = () => {
      const enlarge = zoom.getAttribute('aria-expanded') !== 'true';
      zoom.setAttribute('aria-expanded', String(enlarge));
      zoom.setAttribute('aria-label', enlarge ? 'Shrink menu photo' : 'Enlarge menu photo');
    };
    $('#photo-rotate').onclick = () => {
      const temp = document.createElement('canvas');
      temp.width = canvas.width;
      temp.height = canvas.height;
      temp.getContext('2d').drawImage(canvas, 0, 0);
      canvas.width = temp.height;
      canvas.height = temp.width;
      ctx.translate(canvas.width, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(temp, 0, 0);
      ctx.resetTransform();
      read();
    };
    review.onsubmit = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const labels = area.value
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean);
      function fail(text) {
        const el = $('#photo-error');
        el.textContent = text;
        el.hidden = false;
        el.scrollIntoView({ block: 'nearest' });
      }
      if (!labels.length) return fail('Enter at least one dish.');
      if (labels.some((x) => x.length > 64) || labels.join(', ').length > 650)
        return fail('Use up to 64 characters per dish and 650 in total.');
      const target = clock.at(date.value, time.value);
      if (target == null || target < Math.floor(clock.now()))
        return fail('Choose a serving date and time that hasn’t passed.');
      confirm(labels, date.value, time.value);
    };
    return () => {
      window.removeEventListener('pagehide', closeCamera);
      stop();
      canvas.width = canvas.height = 1;
      panel.remove();
    };
  }
  window.MenuPhoto = { show };
})();
