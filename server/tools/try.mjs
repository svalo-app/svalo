// Goes through the whole program with a real browser: join, sign out and in, sync, an AI connecting with consent, a spare key in a second browser, a password and Google against pretend services, backup, stop, restore.
//   node tools/try.mjs <program> [port]
// Needs playwright (PLAYWRIGHT: a folder whose node_modules has it, CHROME: the browser to use). An ARM program runs through qemu.
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(process.env.PLAYWRIGHT ?? import.meta.url)('playwright');
const bin = process.argv[2], port = process.argv[3] ?? '8195', dir = mkdtempSync(join(tmpdir(), 'svalo-try-')); mkdirSync(dir + '/web');
writeFileSync(dir + '/web/index.html', '<!doctype html><title>t</title>ok');
// The mail service and Google, only pretended. 127.0.0.1 is another site than localhost, as the real ones are
const mails = [], rounds = {};
const others = http.createServer(async (q, r) => {
  let body = ''; for await (const c of q) body += c;
  const u = new URL(q.url, 'http://x'), form = new URLSearchParams(body);
  if (u.pathname === '/o/oauth2/v2/auth') { const p = u.searchParams, code = randomBytes(9).toString('hex'); rounds[code] = p; r.writeHead(200, { 'content-type': 'text/html' }).end(`<a id="me" href="${p.get('redirect_uri')}?state=${p.get('state')}&code=${code}">Eva</a>`); }
  else if (u.pathname !== '/token') r.writeHead(404).end();
  else { const p = rounds[form.get('code')]; assert.equal(createHash('sha256').update(form.get('code_verifier')).digest('base64url'), p.get('code_challenge')); r.end(JSON.stringify({ id_token: 'e30.' + Buffer.from(JSON.stringify({ iss: 'https://accounts.google.com', aud: 'our-number', sub: '42', nonce: p.get('nonce'), exp: Date.now() / 1000 + 600 | 0 })).toString('base64url') + '.x' })); }
}).listen(0, '127.0.0.1'); await new Promise(r => others.once('listening', r)); others.unref();
const post = net.createServer(s => {
  let all = '', mail = false; s.write('220 pretend\r\n'); s.on('error', () => {});
  s.on('data', d => { all += d; for (let n; (n = all.indexOf(mail ? '\r\n.\r\n' : '\r\n')) >= 0;) { const part = all.slice(0, n); all = all.slice(n + (mail ? 5 : 2)); if (mail) { mails.push({ subject: part.match(/^Subject: (.*)$/m)[1], textContent: part.replaceAll('\r', '') }); mail = false; s.write('250 kept\r\n'); } else { mail = part === 'DATA'; s.write(mail ? '354 go on\r\n' : part === 'QUIT' ? '221 bye\r\n' : part.startsWith('AUTH') ? '235 fine\r\n' : '250 fine\r\n'); } } });
}).listen(0, '127.0.0.1'); await new Promise(r => post.once('listening', r)); post.unref();
const pretend = `http://127.0.0.1:${others.address().port}`, mailed = async () => (await until(() => { const n = mails.findIndex(m => m.subject.includes('code')); assert(n >= 0); return mails.splice(n, 1)[0]; })).textContent.match(/^ {4}(\S+)$/m)[1];
const O = `http://localhost:${port}`, env = { ...process.env, SVALO_ORIGIN: O, SVALO_DB: dir + '/s.db', SVALO_LISTEN: '127.0.0.1:' + port, SVALO_WEB: dir + '/web', SVALO_MAIL_HOST: 'localhost', SVALO_MAIL_CONNECT: `127.0.0.1:${post.address().port}`, SVALO_MAIL_USER: 'x', SVALO_MAIL_PASSWORD: 'x', SVALO_MAIL_FROM: 'svalo@example.com', SVALO_GOOGLE: pretend, SVALO_GOOGLE_ID: 'our-number', SVALO_GOOGLE_SECRET: 'x' };
const args = bin.endsWith('musl/release/svalo-server') ? ['qemu-aarch64-static', bin] : [bin];
const cli = (...a) => execFileSync(args[0], [...args.slice(1), ...a], { env }).toString().trim();
const srv = spawn(args[0], args.slice(1), { env, stdio: 'inherit' }); process.on('exit', () => srv.kill('SIGKILL'));
const until = async f => { for (let i = 0; i < 100; i++) { try { return await f(); } catch { await new Promise(r => setTimeout(r, 100)); } } throw new Error('timeout'); };
await until(async () => assert((await fetch(O + '/api/health')).ok)); console.log('health', await (await fetch(O + '/api/health')).json());
const link = cli('invite', '--owner'); assert(link.startsWith(O + '/#join='));
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
try {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(), cdp = await page.context().newCDPSession(page), errors = [];
  page.on('console', m => m.type() === 'error' && errors.push(m.text())); page.on('pageerror', e => errors.push(String(e)));
  await cdp.send('WebAuthn.enable'); await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await page.goto(O + '/');
  const post = `const post=async(p,b,m='POST')=>{const r=await fetch('/api'+p,{method:m,headers:{'Content-Type':'application/json','X-Svalo':'1'},body:JSON.stringify(b)});return{status:r.status,...await r.json()}};`;
  const run = (code, arg) => page.evaluate(`(async a=>{${post}${code}})(${JSON.stringify(arg ?? null)})`);
  const me = await run(`const s=await post('/join/start',{invite:a,name:'Eva'});const c=await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(s.options)});return post('/join/finish',{flow:s.flow,credential:c.toJSON(),device:'Test'})`, link.split('=')[1]);
  assert.equal(me.me?.name, 'Eva', JSON.stringify(me)); assert.equal(me.me.owner, true); assert.equal(await page.evaluate('document.cookie'), '');
  assert.equal((await run(`return post('/signout',{})`)).status, 200); assert.equal((await run(`return post('/sync',{v:1,cursor:null,changes:[]})`)).status, 401);
  const inn = await run(`const s=await post('/signin/start',{});const c=await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(s.options)});return post('/signin/finish',{flow:s.flow,credential:c.toJSON(),device:'Test'})`); assert.equal(inn.me?.name, 'Eva', JSON.stringify(inn));
  assert.equal((await run(`return post('/sync',{v:1,cursor:null,changes:[{kind:'workout',id:'w',base:0,body:{id:'w',name:'W',start:Date.now()-864e5,items:[{ex:'dip',sets:[{kg:10,n:8,rir:2}]}]}}]})`)).results[0].ok, true);
  // an AI program on this computer connects, as Claude Code does
  let got; const back = http.createServer((q, r) => { if (q.url.startsWith('/callback')) got = new URL(q.url, 'http://x').searchParams; r.end('done'); }).listen(0, '127.0.0.1'); await new Promise(r => back.once('listening', r));
  const uri = `http://127.0.0.1:${back.address().port}/callback`, verifier = randomBytes(32).toString('base64url');
  const client = await (await fetch(O + '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Test AI', redirect_uris: [uri] }) })).json();
  await page.goto(O + '/oauth/authorize?' + new URLSearchParams({ client_id: client.client_id, redirect_uri: uri, response_type: 'code', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state: 'xyz', resource: O + '/mcp' }));
  await page.screenshot({ path: join(dir, 'consent.png') }); assert.equal(await page.isChecked('#history'), false);
  assert(await page.isDisabled('#weight')); await page.check('#history'); await page.check('#weight'); await page.uncheck('#history'); assert.equal(await page.isChecked('#weight'), false); await page.check('#history'); await page.check('#weight'); await page.screenshot({ path: join(dir, 'consent-open.png'), fullPage: true }); await page.click('#yes'); await until(() => assert(got)); assert.equal(got.get('state'), 'xyz');
  const tok = await (await fetch(O + '/oauth/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code: got.get('code'), client_id: client.client_id, redirect_uri: uri, code_verifier: verifier }) })).json();
  const mcp = async (method, params) => (await fetch(O + '/mcp', { method: 'POST', headers: { authorization: 'Bearer ' + tok.access_token, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json();
  assert.equal((await mcp('tools/call', { name: 'get_history', arguments: {} })).result.structuredContent.workouts.length, 1);
  assert.equal((await mcp('tools/call', { name: 'propose_workout', arguments: { name: 'A', reason: 'B', items: [{ exercise: 'dip', sets: 3 }] } })).result.isError, false);
  // a machine from a photo, and feedback with a real picture made by the browser
  const m = (await mcp('tools/call', { name: 'propose_machine', arguments: { machines: [{ machine: 'leg-extension', ratio: 1 }], reason: 'photo' } })).result; assert.equal(m.isError, false); assert.deepEqual(m.structuredContent.new_exercises, ['leg-extension']);
  await page.goto(O + '/');
  assert.equal((await run(`return post('/proposals/'+a+'/accept',{})`, m.structuredContent.proposal)).error.code, 'update_app');
  assert.equal((await run(`return post('/proposals/'+a+'/accept',{done:true})`, m.structuredContent.proposal)).proposal.state, 'accepted');
  const shown = await run(`const c=document.createElement('canvas');c.width=390;c.height=844;const g=c.getContext('2d');g.fillStyle='#284';g.fillRect(40,40,200,300);const p=c.toDataURL('image/jpeg',.7).split(',')[1];
    const sent=await post('/feedback/try-picture',{kind:'app',text:'Look',seen:{facts:{ms:12.5},steps:[[3,'Tapped']],picture:p}},'PUT');const n=(await(await fetch('/api/feedback/all')).json()).feedback[0].n;return{sent,same:(await(await fetch('/api/feedback/all/'+n+'/picture')).json()).picture===p}`);
  assert.equal(shown.sent.seen?.picture, true, JSON.stringify(shown)); assert.equal(shown.same, true);
  // one that nobody knows: a warning, no way on without the tick, and "no" stays here
  const strange = await (await fetch(O + '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: ['https://ai.example.org/back'] }) })).json();
  await page.goto(O + '/oauth/authorize?' + new URLSearchParams({ client_id: strange.client_id, redirect_uri: 'https://ai.example.org/back', response_type: 'code', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' }));
  await page.screenshot({ path: join(dir, 'consent-unknown.png'), fullPage: true });
  assert(await page.isVisible('.warn')); assert(await page.isDisabled('#yes')); await page.check('#sure'); assert(await page.isEnabled('#yes'));
  await page.click('#no'); await until(async () => assert.match(await page.textContent('#say'), /Nothing was connected/)); assert(page.url().startsWith(O));
  // a spare key, made as docs/api.md says, lets a second browser in, which is new and can be refused
  const { domain } = await (await fetch(O + '/api/health')).json(); assert.equal(domain, 'localhost'); await page.goto(O + '/');
  const derive = `const te=new TextEncoder(),derive=async(typed,domain)=>{const k=typed.toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1');const b=await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt:new Uint8Array(),info:te.encode('svalo spare key 1|'+domain+'|sign in')},await crypto.subtle.importKey('raw',te.encode(k),'HKDF',false,['deriveBits']),256);return btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=/g,'')};`;
  assert.equal(await run(`${derive}return derive(' k7mp 2xqr-9wtz ovhn-iLc4','my.example.com')`), 'gSMcTNJWT-b-fiUdO657A9Jt4Q4LMy1lDu6RLhV1QEY');
  const made = await run(`${derive}return post('/spare-key',{value:await derive('0123-4567-89AB-CDEF-GHJK',a)})`, domain); assert.equal(made.spareKey?.doubtful, false, JSON.stringify(made));
  const other = await (await browser.newContext()).newPage(); await other.goto(O + '/');
  const found = await other.evaluate(`(async()=>{${post}${derive}const r=await post('/signin/key',{value:await derive('o123 4567 89ab cdef ghjk',${JSON.stringify(domain)}),device:'Found'});return{r,left:(await post('/me',{},'DELETE')).error?.code}})()`);
  assert.equal(found.r.me?.returns[0]?.mine, true, JSON.stringify(found)); assert.equal(found.left, 'new_sign_in');
  const gone = await run(`const m=await(await fetch('/api/me')).json();return post('/returns/'+m.returns[0].id+'/refuse',{})`); assert.deepEqual(gone.returns, []); assert.equal(gone.devices.length, 1);
  assert.equal(await other.evaluate(`fetch('/api/me').then(r=>r.status)`), 401); await other.context().close();
  back.close(); assert.deepEqual(errors.filter(e => !/401|426|favicon|404/.test(e)), []);
  cli('backup', dir + '/copy.db');
  // an address with a password, and Google, whose way back comes from another site
  assert.deepEqual(await (await fetch(O + '/api/ways')).json(), { mail: true, password: true, google: true, app: false });
  const confirm = `const s=await post('/signin/start',{});const c=await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(s.options)});await post('/signin/finish',{flow:s.flow,credential:c.toJSON(),device:'Test'});`;
  const asked = await run(`${confirm}return post('/email',{address:'eva@example.com'})`); assert(asked.flow, JSON.stringify(asked));
  assert.equal((await run(`return post('/email/finish',a)`, { flow: asked.flow, code: await mailed() })).email?.address, 'eva@example.com');
  assert.equal((await run(`return post('/password',{password:'password1234567'})`)).error.code, 'weak_password'); assert((await run(`return post('/password',{password:'seven green lamps on a hill'})`)).password);
  const google = async (p, what) => { await p.goto(O + '/'); const go = await p.evaluate(`(async()=>{${post}return post('/google/start',{what:'${what}'})})()`); await p.goto(go.url); await p.click('#me'); await p.waitForURL(O + '/#google=*'); return p.evaluate(`(async()=>{${post}return post('/google/finish',{ticket:location.hash.slice(8),device:'Test'})})()`); };
  const linked = await google(page, 'add'); assert(linked.me?.google, JSON.stringify(linked));
  const third = await (await browser.newContext()).newPage(); await third.goto(O + '/');
  const took = Date.now(), typed = await third.evaluate(`(async()=>{${post}return post('/signin/password',{address:'Eva@example.com',password:'seven green lamps on a hill',device:'Other'})})()`); console.log('password checked in', Date.now() - took, 'ms');
  assert.equal(typed.me?.returns.at(-1).how, 'password', JSON.stringify(typed));
  const both = await google(third, 'signin'); assert(!both.me.returns.some(r => r.mine), 'two ways: no longer new');
  // a code by mail, from a page of its own: what grew out of it is new, and the page never sees another address's code
  const fourth = await (await browser.newContext()).newPage(); await fourth.goto(O + '/'); mails.length = 0;
  const wants = await fourth.evaluate(`(async()=>{${post}return post('/signin/mail',{address:'EVA@example.com'})})()`); assert(wants.expires - Date.now() <= 600_000 && wants.expires - Date.now() > 540_000);
  const inside = await fourth.evaluate(`(async()=>{${post}return post('/signin/mail/finish',{flow:'${wants.flow}',code:'${await mailed()}',device:'Mail'})})()`); assert.equal(inside.me?.returns.find(r => r.mine)?.how, 'mail', JSON.stringify(inside)); await fourth.context().close();
  // somebody who waits in a room must not hold up the end of the program
  const pass = 'p'.repeat(43), room = O + '/api/rooms/' + 'r'.repeat(16), locked = { authorization: 'Bearer ' + pass, 'x-svalo': '1', 'content-type': 'application/json' };
  await page.goto(O + '/'); const opened = await run(`return post('/rooms/'+'r'.repeat(16),{pass:a},'PUT')`, pass); assert(opened.born, JSON.stringify(opened));
  assert.equal((await (await fetch(room + '/phones/' + 'a'.repeat(16), { method: 'PUT', headers: locked, body: JSON.stringify({ data: 'x'.repeat(64000) }) })).json()).v, 1);
  const waiting = fetch(`${room}/phones?seen=1&born=${opened.born}&wait=25`, { headers: locked }).then(r => r.status); await new Promise(r => setTimeout(r, 500));
  const t = Date.now(); srv.kill('SIGTERM'); const code = await new Promise(r => srv.once('exit', r)); console.log('stopped with', code, 'after', Date.now() - t, 'ms'); assert.equal(code, 0); assert(Date.now() - t < 5000); assert.equal(await waiting, 404);
  rmSync(dir + '/s.db'); rmSync(dir + '/s.db-wal', { force: true }); rmSync(dir + '/s.db-shm', { force: true }); cli('restore', dir + '/copy.db'); assert.match(cli('people'), /Eva/); console.log('all good, picture of the consent page in', dir);
} finally { await browser.close(); srv.kill('SIGKILL'); }
