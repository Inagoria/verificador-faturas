/* Cifra com palavra-passe, com o Web Crypto do browser: AES-GCM 256 e chave derivada com PBKDF2-SHA256.
   A palavra-passe nunca é guardada; em memória fica só a chave, que não se consegue extrair. */
(function (root) {
  'use strict';
  const ITER = 600000;
  /* Um ficheiro adulterado não pode pedir voltas sem fim, nem quase nenhumas. */
  const MIN = 100000,
    MAX = 5000000;
  const web = globalThis.crypto;
  const utf8 = (s) => new TextEncoder().encode(s);
  const toB64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  function parse(text) {
    try {
      const e = JSON.parse(text);
      if (!e || e.app !== 'verificador' || e.cifrado !== 1) return null;
      if (!Number.isInteger(e.iter) || e.iter < MIN || e.iter > MAX) return null;
      return [e.salt, e.iv, e.data].every((v) => typeof v === 'string') ? e : null;
    } catch (e) {
      return null;
    }
  }

  async function derive(password, salt, iter) {
    const base = await web.subtle.importKey('raw', utf8(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
    const key = await web.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(salt), iterations: iter },
      base,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    return { key, salt, iter };
  }

  const create = (password) => derive(password, toB64(web.getRandomValues(new Uint8Array(16))), ITER);

  async function seal(vault, text) {
    const iv = web.getRandomValues(new Uint8Array(12));
    const data = await web.subtle.encrypt({ name: 'AES-GCM', iv }, vault.key, utf8(text));
    return JSON.stringify({
      app: 'verificador',
      cifrado: 1,
      iter: vault.iter,
      salt: vault.salt,
      iv: toB64(iv),
      data: toB64(new Uint8Array(data))
    });
  }

  /* Falha se a chave for outra ou se um único byte tiver sido alterado. */
  async function open(vault, text) {
    const e = parse(text);
    if (!e) throw new Error('não está cifrado');
    const data = await web.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(e.iv) }, vault.key, fromB64(e.data));
    return new TextDecoder().decode(data);
  }

  async function unlock(password, text) {
    const e = parse(text);
    if (!e) throw new Error('não está cifrado');
    const vault = await derive(password, e.salt, e.iter);
    return { vault, text: await open(vault, text) };
  }

  const isSealed = (text) => !!text && !!parse(text);
  const sameKey = (vault, text) => {
    const e = parse(text);
    return !!vault && !!e && e.salt === vault.salt && e.iter === vault.iter;
  };
  async function digest(text) {
    return toB64(new Uint8Array(await web.subtle.digest('SHA-256', utf8(text))));
  }

  const Cifra = { create, seal, open, unlock, isSealed, sameKey, digest };
  if (typeof module !== 'undefined' && module.exports) module.exports = Cifra;
  else root.Cifra = Cifra;
})(this);
