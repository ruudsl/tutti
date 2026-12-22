#!/usr/bin/env node
// Start Tutti met een verse database en loopt pagina's af als verschillende rollen.
// Zie SKILL.md in deze map. Kort:
//
//   node .claude/skills/app-per-rol-nakijken/nakijken.mjs --pad / --rollen beheerder,lid,dirigent
//   node .claude/skills/app-per-rol-nakijken/nakijken.mjs --pad /members --modules inventory=uit --tekst "In bruikleen"
//
// Draai het vanuit de hoofdmap van de repository (of geef --repo). Het kiest zelf
// vrije poorten, dus het botst niet met een dev-server die al draait.

import { createRequire } from 'module';
import { spawn, execFileSync } from 'child_process';
import { randomUUID } from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';

// ---------------------------------------------------------------- argumenten
const args = process.argv.slice(2);
const opties = { paden: [], rollen: [], modules: {}, tekst: [], nietTekst: [], repo: process.cwd(), wacht: 2500 };
for (let i = 0; i < args.length; i++) {
  const [sleutel, waarde] = [args[i], args[i + 1]];
  const lijst = (w) =>
    w
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  if (sleutel === '--pad') {
    opties.paden.push(...lijst(waarde));
    i++;
  } else if (sleutel === '--rollen') {
    opties.rollen.push(...lijst(waarde));
    i++;
  } else if (sleutel === '--modules') {
    for (const m of lijst(waarde)) {
      const [k, v] = m.split('=');
      opties.modules[k] = v !== 'uit';
    }
    i++;
  } else if (sleutel === '--tekst') {
    opties.tekst.push(waarde);
    i++;
  } else if (sleutel === '--niet-tekst') {
    opties.nietTekst.push(waarde);
    i++;
  } else if (sleutel === '--repo') {
    opties.repo = path.resolve(waarde);
    i++;
  } else if (sleutel === '--wacht') {
    opties.wacht = Number(waarde);
    i++;
  } else if (sleutel === '--help' || sleutel === '-h') {
    console.log(fs.readFileSync(new URL('./SKILL.md', import.meta.url), 'utf8'));
    process.exit(0);
  } else {
    console.error(`Onbekend argument: ${sleutel}`);
    process.exit(2);
  }
}
if (!opties.paden.length) opties.paden = ['/'];
if (!opties.rollen.length) opties.rollen = ['beheerder', 'commissie', 'dirigent', 'lid'];

// De accounts in de seed. Wachtwoord voor iedereen: Nakijken!2026
const ACCOUNTS = {
  beheerder: { email: 'admin@harmonie.nl', rol: 'admin' },
  bestuur: { email: 'bestuur@harmonie.nl', rol: 'board', naam: ['Bea', 'Bestuur'] },
  commissie: {
    email: 'commissie@harmonie.nl',
    rol: 'music_committee',
    naam: ['Carla', 'Commissie'],
    instrumenten: ['Clarinet'],
  },
  dirigent: { email: 'dirigent@harmonie.nl', rol: 'conductor', naam: ['Dirk', 'Dirigent'] },
  materiaal: { email: 'materiaal@harmonie.nl', rol: 'equipment_committee', naam: ['Mo', 'Materiaal'] },
  uniform: { email: 'uniform@harmonie.nl', rol: 'uniforms_committee', naam: ['Uma', 'Uniform'] },
  lid: { email: 'lid@harmonie.nl', rol: 'member', naam: ['Lotte', 'Lid'], instrumenten: ['Trumpet'] },
  lid2: { email: 'lid2@harmonie.nl', rol: 'member', naam: ['Lars', 'Lid'], instrumenten: ['Trumpet', 'Flugelhorn'] },
};
const WACHTWOORD = 'Nakijken!2026';
for (const r of opties.rollen)
  if (!ACCOUNTS[r]) {
    console.error(`Onbekende rol "${r}". Kies uit: ${Object.keys(ACCOUNTS).join(', ')}`);
    process.exit(2);
  }

const repo = opties.repo;
const require = createRequire(path.join(repo, 'package.json'));
const requireBackend = createRequire(path.join(repo, 'backend', 'package.json'));
const { chromium } = require('playwright');
const werkmap = fs.mkdtempSync(path.join(os.tmpdir(), 'tutti-nakijken-'));
const db = path.join(werkmap, 'tutti.db');
const logPad = path.join(werkmap, 'server.log');
const log = fs.openSync(logPad, 'w');

const vrijePoort = () =>
  new Promise((klaar) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => klaar(p));
    });
  });
const backendPoort = await vrijePoort();
const frontendPoort = await vrijePoort();

const env = {
  ...process.env,
  NODE_ENV: 'development',
  PORT: String(backendPoort),
  DB_PATH: db,
  JWT_SECRET: 'nakijken-jwt-geheim-dat-lang-genoeg-is-0123456789abcdef',
  ENCRYPTION_SECRET: 'nakijken-versleutel-geheim-lang-genoeg-0123456789abcdef',
  ADMIN_INIT_PASSWORD: WACHTWOORD,
  CAPTCHA_ENABLED: 'false',
  RATE_LIMIT_MAX_REQUESTS: '100000',
  AUTH_RATE_LIMIT_MAX_REQUESTS: '100000',
  FRONTEND_URL: `http://localhost:${frontendPoort}`,
};

const processen = [];
const start = (cmd, argv, cwd) => {
  const p = spawn(cmd, argv, { cwd, env, stdio: ['ignore', log, log], detached: true });
  processen.push(p);
  return p;
};
const stop = (p) => {
  try {
    process.kill(-p.pid, 'SIGTERM');
  } catch {
    // Al gestopt.
  }
};
const opruimen = () => {
  for (const p of processen) stop(p);
};
process.on('exit', opruimen);
process.on('SIGINT', () => process.exit(130));
const wacht = async (url, sec = 120) => {
  for (let i = 0; i < sec; i++) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
    } catch {
      // Nog niet bereikbaar; straks weer.
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${url} kwam niet op binnen ${sec} s; zie ${logPad}`);
};

// ------------------------------------------------- database: schema en seed
console.error(`Werkmap: ${werkmap}`);
execFileSync('npx', ['tsx', 'src/migrations/cli.ts', 'up'], {
  cwd: path.join(repo, 'backend'),
  env,
  stdio: ['ignore', log, log],
});
// Eén keer starten: dan maakt de server de vereniging, de beheerder en de
// standaardinstrumenten. Daarna stoppen, want sql.js houdt de database in het
// geheugen en schrijft hem zelf weg; een seed onder een draaiende server gaat verloren.
const eersteStart = start('npx', ['tsx', 'src/index.ts'], path.join(repo, 'backend'));
await wacht(`http://127.0.0.1:${backendPoort}/api/health`);
await new Promise((r) => setTimeout(r, 1500));
stop(eersteStart);
await new Promise((r) => setTimeout(r, 2500));

const initSqlJs = requireBackend('sql.js');
const bcrypt = requireBackend('bcryptjs');
const SQL = await initSqlJs();
const d = new SQL.Database(fs.readFileSync(db));
const een = (q, p = []) => {
  const s = d.prepare(q);
  s.bind(p);
  const r = s.step() ? s.getAsObject() : null;
  s.free();
  return r;
};
const run = (q, p = []) => d.run(q, p);
const id = () => randomUUID();
const vid = een('SELECT id FROM associations LIMIT 1').id;
const hash = bcrypt.hashSync(WACHTWOORD, 10);
run("UPDATE users SET moet_wachtwoord_wijzigen = 0, password_hash = ? WHERE email = 'admin@harmonie.nl'", [hash]);
const orkest = id();
run('INSERT INTO orchestras (id, name, association_id) VALUES (?,?,?)', [orkest, 'Harmonie', vid]);
const admin = een("SELECT id FROM users WHERE email = 'admin@harmonie.nl'").id;
const gebruikers = { beheerder: admin };
for (const [sleutel, a] of Object.entries(ACCOUNTS)) {
  if (sleutel === 'beheerder') continue;
  const uid = id();
  gebruikers[sleutel] = uid;
  run(
    `INSERT INTO users (id, email, password_hash, first_name, last_name, role, status, association_id, failed_login_attempts, moet_wachtwoord_wijzigen)
       VALUES (?,?,?,?,?,?,'active',?,0,0)`,
    [uid, a.email, hash, a.naam[0], a.naam[1], a.rol, vid],
  );
  run('INSERT INTO user_orchestras (user_id, orchestra_id) VALUES (?,?)', [uid, orkest]);
  for (const naam of a.instrumenten ?? []) {
    const instrument = een('SELECT id FROM instruments WHERE lower(name) = lower(?) LIMIT 1', [naam]);
    if (instrument) run('INSERT INTO user_instruments (user_id, instrument_id) VALUES (?,?)', [uid, instrument.id]);
  }
}
// Toestemming voor de privacyverklaring; anders staat elke rol op dat scherm.
for (const [uid] of d.exec('SELECT id FROM users')[0].values) {
  run(
    "INSERT INTO privacy_consents (id, user_id, consent_version, ip_address, user_agent) VALUES (?,?,'1.0','127.0.0.1','nakijken')",
    [id(), uid],
  );
}
// Wat gegevens om naar te kijken.
const titel = (t) => {
  const tid = id();
  run('INSERT INTO music_titles (id, title, association_id) VALUES (?,?,?)', [tid, t, vid]);
  return tid;
};
run(
  `INSERT INTO loans (id, music_title_id, borrower_name, borrower_email, status, created_by, date_out) VALUES (?,?,?,?,'active',?,date('now'))`,
  [id(), titel('Bolero'), 'Lotte Lid', 'lid@harmonie.nl', admin],
);
run(
  `INSERT INTO loans (id, music_title_id, borrower_name, borrower_email, status, created_by, date_out) VALUES (?,?,?,?,'active',?,date('now'))`,
  [id(), titel('Pirates of the Caribbean'), 'Lars Lid', 'lid2@harmonie.nl', admin],
);
titel('Ouverture 1812');
const repetitie = id();
run(
  `INSERT INTO rehearsals (id, association_id, orchestra_id, date, start_time, end_time, location, type, created_by)
     VALUES (?,?,?,date('now','+3 days'),'20:00','22:00','Muziekzaal','regular',?)`,
  [repetitie, vid, orkest, admin],
);
run('INSERT INTO rehearsal_attendance (id, rehearsal_id, user_id, member_name, status) VALUES (?,?,?,?,?)', [
  id(),
  repetitie,
  gebruikers.lid,
  'Lotte Lid',
  'accepted',
]);
const concert = id();
run(`INSERT INTO concerts (id, association_id, name, date, created_by) VALUES (?,?,?,date('now','+20 days'),?)`, [
  concert,
  vid,
  'Najaarsconcert',
  admin,
]);
run('INSERT INTO ticket_types (id, concert_id, name, price, quantity, sold) VALUES (?,?,?,?,?,?)', [
  id(),
  concert,
  'Volwassene',
  12.5,
  200,
  37,
]);
run(
  `INSERT INTO instrument_assets (id, association_id, name, instrument_type, category, status, assigned_to_user_id, assigned_date, created_by)
     VALUES (?,?,?,?,?,?,?,date('now'),?)`,
  [id(), vid, 'Trompet Yamaha', 'Trumpet', 'brass', 'on_loan', gebruikers.lid, admin],
);
for (const [module, aan] of Object.entries(opties.modules)) {
  run('DELETE FROM association_modules WHERE association_id = ? AND module_key = ?', [vid, module]);
  run('INSERT INTO association_modules (id, association_id, module_key, enabled) VALUES (?,?,?,?)', [
    id(),
    vid,
    module,
    aan ? 1 : 0,
  ]);
}
fs.writeFileSync(db, Buffer.from(d.export()));

// ------------------------------------------------ app starten op eigen poorten
start('npx', ['tsx', 'src/index.ts'], path.join(repo, 'backend'));
const viteConfig = path.join(werkmap, 'vite.nakijken.config.mjs');
const doel = `http://127.0.0.1:${backendPoort}`;
fs.writeFileSync(
  viteConfig,
  `import basis from ${JSON.stringify(path.join(repo, 'frontend', 'vite.config.ts'))};
const b = typeof basis === 'function' ? await basis({ command: 'serve', mode: 'development' }) : basis;
export default { ...b, server: { ...b.server, port: ${frontendPoort}, strictPort: true,
  proxy: { '/api': { target: '${doel}', changeOrigin: true }, '/socket.io': { target: '${doel}', changeOrigin: true, ws: true } } } };
`,
);
start(
  'npx',
  ['vite', '--config', viteConfig, '--port', String(frontendPoort), '--strictPort'],
  path.join(repo, 'frontend'),
);
await wacht(`http://127.0.0.1:${backendPoort}/api/health`);
await wacht(`http://localhost:${frontendPoort}/`);

// ------------------------------------------------------------ rondlopen
const browser = await chromium.launch();
const uitkomst = [];
for (const rol of opties.rollen) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => {
    // De rondleiding bij de eerste keer inloggen legt zich over elke pagina.
    const oud = Storage.prototype.getItem;
    Storage.prototype.getItem = function (k) {
      return String(k).startsWith('onboarding_completed') ? 'true' : oud.call(this, k);
    };
  });
  const p = await ctx.newPage();
  let fase = 'inloggen';
  const verzoeken = [];
  p.on('response', (r) => {
    const u = r.url();
    if (u.includes('/api/') && r.status() >= 400 && fase !== 'inloggen')
      verzoeken.push(`${r.status()} ${r.request().method()} ${u.replace(/^https?:\/\/[^/]+/, '')}`);
  });
  const paginafouten = [];
  p.on('pageerror', (e) => paginafouten.push(String(e).slice(0, 300)));
  await p.goto(`http://localhost:${frontendPoort}/login`);
  await p.fill('#email', ACCOUNTS[rol].email);
  await p.fill('#password', WACHTWOORD);
  await p.press('#password', 'Enter');
  await p.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30000 });
  for (const pad of opties.paden) {
    fase = pad;
    verzoeken.length = 0;
    paginafouten.length = 0;
    await p.goto(`http://localhost:${frontendPoort}${pad}`);
    await p.waitForLoadState('networkidle').catch(() => {});
    await p.waitForTimeout(opties.wacht);
    const tekst = await p.locator('body').innerText();
    const schermafdruk = path.join(werkmap, `${rol}${pad.replace(/[^a-z0-9]+/gi, '_')}.png`);
    await p.screenshot({ path: schermafdruk, fullPage: true });
    uitkomst.push({
      rol,
      pad,
      foutantwoorden: [...verzoeken],
      paginafouten: [...paginafouten],
      ontbreekt: opties.tekst.filter((t) => !tekst.includes(t)),
      onterecht: opties.nietTekst.filter((t) => tekst.includes(t)),
      schermafdruk,
    });
  }
  await ctx.close();
}
await browser.close();
opruimen();

// ------------------------------------------------------------ verslag
let alles = true;
for (const u of uitkomst) {
  const goed = !u.foutantwoorden.length && !u.paginafouten.length && !u.ontbreekt.length && !u.onterecht.length;
  alles &&= goed;
  console.log(`${goed ? 'GOED ' : 'FOUT '} ${u.rol.padEnd(10)} ${u.pad}`);
  for (const f of u.foutantwoorden) console.log(`        antwoord   ${f}`);
  for (const f of u.paginafouten) console.log(`        paginafout ${f}`);
  for (const t of u.ontbreekt) console.log(`        ontbreekt  "${t}"`);
  for (const t of u.onterecht) console.log(`        onterecht  "${t}"`);
  console.log(`        schermafdruk ${u.schermafdruk}`);
}
fs.writeFileSync(path.join(werkmap, 'uitkomst.json'), JSON.stringify(uitkomst, null, 1));
console.log(`\n${alles ? 'Alles goed.' : 'Niet alles goed.'} Serverlog: ${logPad}`);
process.exit(alles ? 0 : 1);
