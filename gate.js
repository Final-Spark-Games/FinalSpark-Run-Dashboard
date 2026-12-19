/* FinalSpark run data: the team site's password gate.
 *
 * The team site (Unity: Run Simulator > Team site) is a public GitHub Page, so its data is sealed
 * with the team password (SimSite.Seal in Unity). This asks for the password, opens the data, and
 * starts dashboard.js on it. The page Unity opens from this folder reads data.js instead and never
 * loads this file.
 *
 * data.enc.json: { v, iter, salt, iv, mac, data }, base64 where binary.
 *   keys = PBKDF2-SHA256(password as UTF-8, salt, iter) -> 64 bytes
 *   mac  = HMAC-SHA256(keys[32..64], iv + data), checked first: a wrong password fails here
 *   data = AES-256-CBC(keys[0..32], iv) of the gzip of the dashboard's JSON
 */
(function () {
  'use strict';
  const REMEMBER = 'finalspark-run-data-password';
  const app = document.getElementById('app');
  app.hidden = true;

  // ---------------------------------------------------------------- the form

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v === null || v === undefined) continue;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...kids);
    return e;
  }

  const input = h('input', { type: 'password', name: 'password', autocomplete: 'current-password', placeholder: 'Team password', required: true, 'aria-label': 'Team password' });
  const remember = h('input', { type: 'checkbox', checked: true });
  const button = h('button', { type: 'submit', text: 'Open' });
  const message = h('p', { class: 'gate-message', role: 'alert' });
  const form = h('form', { class: 'gate-box' },
    h('h1', { text: 'FinalSpark run data' }),
    h('p', { class: 'gate-sub', text: 'For the FinalSpark team. Enter the team password to open the run data.' }),
    input,
    h('label', { class: 'gate-remember' }, remember, ' Remember on this computer'),
    button,
    message);
  const gate = h('div', { class: 'gate' }, form);
  document.body.prepend(gate);

  function say(text, bad) {
    message.textContent = text || '';
    message.classList.toggle('bad', !!bad);
  }
  function busy(on) {
    button.disabled = input.disabled = on;
    button.textContent = on ? 'Opening…' : 'Open';
  }

  // ---------------------------------------------------------------- the data

  const sealed = fetch('data.enc.json', { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : null))
    .catch(() => null);

  const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

  /** The dashboard's data, or null for a wrong password. Throws if the file can't be opened at all. */
  async function open(password, s) {
    const salt = bytes(s.salt), iv = bytes(s.iv), mac = bytes(s.mac), data = bytes(s.data);
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const keys = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: s.iter }, base, 512));
    const signKey = await crypto.subtle.importKey('raw', keys.slice(32), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const signed = new Uint8Array(iv.length + data.length);
    signed.set(iv);
    signed.set(data, iv.length);
    if (!(await crypto.subtle.verify('HMAC', signKey, mac, signed))) return null;
    const aesKey = await crypto.subtle.importKey('raw', keys.slice(0, 32), 'AES-CBC', false, ['decrypt']);
    const zipped = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, aesKey, data);
    const text = await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    return JSON.parse(text);
  }

  function start(data, remembered) {
    window.RUN_DATA = data;
    gate.remove();
    app.hidden = false;
    if (remembered) {
      // A way to stop remembering, beside the date the data was gathered.
      const lock = h('button', { type: 'button', class: 'gate-lock', text: 'Forget the password' });
      lock.addEventListener('click', () => { localStorage.removeItem(REMEMBER); location.reload(); });
      const sub = document.getElementById('built');
      if (sub) sub.after(lock);
    }
    document.body.append(h('script', { src: 'dashboard.js' }));
  }

  function nothingYet() {
    form.replaceChildren(form.firstChild, h('p', { class: 'gate-sub', text: 'Nothing has been published yet. In Unity: Run Simulator > Team site > Publish it now.' }));
  }
  sealed.then(s => { if (!s) nothingYet(); });

  async function attempt(password, fromMemory) {
    busy(true);
    say(fromMemory ? 'Opening with the remembered password…' : '');
    const s = await sealed;
    if (!s) { busy(false); nothingYet(); return; }
    let data;
    try {
      data = await open(password, s);
    } catch (e) {
      busy(false);
      say(window.crypto && crypto.subtle && window.DecompressionStream
        ? 'The published data couldn\'t be opened. Try again after the next publish.'
        : 'This browser can\'t open the data. Use a current Chrome, Edge, Firefox or Safari.', true);
      return;
    }
    busy(false);
    if (!data) {
      if (fromMemory) {
        localStorage.removeItem(REMEMBER);
        say('The password has changed. Enter the new one.', true);
      } else {
        say('That isn\'t the password.', true);
        input.select();
      }
      return;
    }
    const keep = fromMemory || remember.checked;
    if (keep) localStorage.setItem(REMEMBER, password);
    else localStorage.removeItem(REMEMBER);
    start(data, keep);
  }

  form.addEventListener('submit', e => {
    e.preventDefault();
    if (input.value) attempt(input.value, false);
  });

  const remembered = localStorage.getItem(REMEMBER);
  if (remembered) attempt(remembered, true);
  else input.focus();
})();
