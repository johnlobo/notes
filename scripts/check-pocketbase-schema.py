#!/usr/bin/env python3
"""Import and permission checks against a disposable, loopback-only PocketBase.
Usage: python3 scripts/check-pocketbase-schema.py --pocketbase /path/to/pocketbase
No access to the production API or credentials is required.
"""
import argparse
import io
import zipfile
import wave
import base64
import hashlib
import http.server
import threading
import urllib.parse
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time
import urllib.error
import urllib.request


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pocketbase', required=True)
    parser.add_argument('--web', action='store_true', help='Also exercise the built Next.js app against the disposable backend')
    args = parser.parse_args()
    binary = str(Path(args.pocketbase).resolve())
    schema = json.loads((Path(__file__).resolve().parents[1] / 'pb/colecciones.json').read_text())
    with tempfile.TemporaryDirectory(prefix='notes-pb-check-') as folder:
        password = secrets.token_urlsafe(32)
        subprocess.run([binary, 'superuser', 'upsert', 'schema@example.test', password, '--dir='+folder,'--migrationsDir='+str(Path(folder)/'migrations')], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        base = f'http://127.0.0.1:{port}'
        process_log=tempfile.TemporaryFile()
        process = subprocess.Popen([binary, 'serve', '--http='+f'127.0.0.1:{port}', '--dir='+folder,'--migrationsDir='+str(Path(folder)/'migrations'),'--automigrate=false'], stdout=process_log, stderr=process_log)
        def request(method, path, body=None, token=None, headers=None, raw=None):
            h = {'Content-Type': 'application/json', **(headers or {})}
            if token:
                h['Authorization'] = token
            data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
            try:
                with urllib.request.urlopen(urllib.request.Request(base+path, data, headers=h, method=method)) as r:
                    payload = r.read()
                    return r.status, json.loads(payload or 'null') if r.headers.get('Content-Type', '').startswith('application/json') else payload
            except urllib.error.HTTPError as e:
                return e.code, json.loads(e.read())
        def expect(result, code):
            assert result[0] == code, f'Expected {code}, got {result[0]}: {result[1]}'
            return result[1]
        def create(collection, data, token):
            return expect(request('POST', f'/api/collections/{collection}/records', data, token), 200)
        def patch(collection, id, data, token, headers=None):
            return request('PATCH', f'/api/collections/{collection}/records/{id}', data, token, headers)
        def get(collection, id, token=None):
            return request('GET', f'/api/collections/{collection}/records/{id}', token=token)
        try:
            for _ in range(300):
                try:
                    if request('GET', '/api/health')[0] == 200:
                        break
                except OSError:
                    pass
                if process.poll() is not None:
                    process_log.seek(0);raise AssertionError('\n'.join(process_log.read().decode().splitlines()[-4:]))
                time.sleep(.05)
            else:
                process_log.seek(0);raise AssertionError('Local PocketBase did not become ready: '+'\n'.join(process_log.read().decode().splitlines()[-4:]))
            admin = expect(request('POST', '/api/collections/_superusers/auth-with-password', {'identity': 'schema@example.test', 'password': password}), 200)['token']
            # Mirror the existing users restrictions without introducing a real OAuth provider.
            expect(request('PATCH', '/api/collections/users', {'createRule': "@request.context = 'oauth2'", 'passwordAuth': {'enabled': False}}, admin), 200)
            users_before = expect(request('GET', '/api/collections/users', token=admin), 200)
            legacy=json.loads(json.dumps(schema))
            for collection in legacy:
                collection['fields']=[field for field in collection['fields'] if field['name'] not in ['position','pinned']]
            expect(request('PUT', '/api/collections/import', {'collections': legacy, 'deleteMissing': False}, admin), 204)
            migration=Path(__file__).resolve().parents[1]/'deploy/organization-schema.mjs'
            for _ in range(2):
                migrated=subprocess.run(['node',str(migration)],input=json.dumps({'api':base+'/api','identity':'schema@example.test','password':password,'mode':'apply'}),text=True,capture_output=True)
                assert migrated.returncode==0 and 'NOTES_ORGANIZATION_SCHEMA_OK' in migrated.stdout,migrated.stderr
            for _ in range(2):
                expect(request('PUT', '/api/collections/import', {'collections': schema, 'deleteMissing': False}, admin), 204)
            users_after = expect(request('GET', '/api/collections/users', token=admin), 200)
            assert users_before == users_after, 'Import changed the users collection!'
            print('PASS: import, reimport and preservation of users/login settings')
            # Password auth is enabled only on this disposable local test instance.
            expect(request('PATCH', '/api/collections/users', {'passwordAuth': {'enabled': True}}, admin), 200)
            users = []
            for email in ['alice@example.test', 'bob@example.test']:
                user = create('users', {'email': email, 'password': password, 'passwordConfirm': password, 'verified': True}, admin)
                token = expect(request('POST', '/api/collections/users/auth-with-password', {'identity': email, 'password': password}), 200)['token']
                users.append((user['id'], token))
            alice, atoken = users[0]
            bob, btoken = users[1]
            expect(request('PATCH', '/api/collections/users', {'passwordAuth': {'enabled': False}}, admin), 200)
            a = create('notebooks', {'owner': alice, 'name': 'Alice'}, atoken)
            b = create('notebooks', {'owner': bob, 'name': 'Bob'}, btoken)
            base_note = {'owner': alice, 'notebook': a['id'], 'title': 'Una idea', 'content': '<p>Privado</p>', 'tags': ['Ideas'], 'version': 1}
            n = create('notes', base_note, atoken)
            create('notes', {**base_note, 'title': 'Otra idea'}, atoken)
            hashed = {**base_note, 'source_hash': 'a'*64}
            create('notes', hashed, atoken)
            expect(request('POST', '/api/collections/notes/records', hashed, atoken), 400)
            create('notes', {**hashed, 'owner': bob, 'notebook': b['id']}, btoken)
            print('PASS: unique import fingerprint per owner, multiple native notes allowed')
            for collection, record in [('notebooks', a), ('notes', n)]:
                expect(get(collection, record['id']), 404)
                expect(get(collection, record['id'], btoken), 404)
                listed = expect(request('GET', f'/api/collections/{collection}/records?filter=owner%3D%22{alice}%22', token=btoken), 200)
                assert not listed['items']
                assert request('PATCH', f'/api/collections/{collection}/records/{record["id"]}', {'title': 'Robada'}, btoken)[0] == 404
                assert request('DELETE', f'/api/collections/{collection}/records/{record["id"]}', token=btoken)[0] == 404
            expect(request('POST', '/api/collections/notes/records', {**base_note, 'notebook': b['id']}, atoken), 400)
            expect(request('POST', '/api/collections/notes/records', {**base_note, 'owner': bob}, atoken), 400)
            expect(patch('notebooks', a['id'], {'owner': bob}, atoken), 404)
            expect(patch('notes', n['id'], {'owner': bob, 'version': 2}, atoken, {'X-Expected-Version': '1'}), 404)
            expect(patch('notes', n['id'], {'notebook': b['id'], 'version': 2}, atoken, {'X-Expected-Version': '1'}), 404)
            print('PASS: anonymous/foreign access, ownership changes and foreign notebook links denied')
            expect(patch('notes', n['id'], {'title': 'Sin control', 'version': 2}, atoken), 404)
            expect(patch('notes', n['id'], {'title': 'Guardada', 'version': 2}, atoken, {'X-Expected-Version': '1'}), 200)
            expect(patch('notes', n['id'], {'title': 'Obsoleta', 'version': 2}, atoken, {'X-Expected-Version': '1'}), 404)
            expect(patch('notes', n['id'], {'title': 'Sin incremento', 'version': 2}, atoken, {'X-Expected-Version': '2'}), 404)
            assert expect(get('notes', n['id'], atoken), 200)['title'] == 'Guardada'
            print('PASS: concurrent edits require matching version and an increment')
            # A real multipart upload exercises file validation and protected downloads.
            def upload(owner, note, token, name='privado.txt'):
                boundary = 'cn-'+secrets.token_hex(12)
                body = b''
                for key, value in {'owner': owner, 'note': note, 'filename': name, 'mime': 'text/plain'}.items():
                    body += f'--{boundary}\r\nContent-Disposition: form-data; name="{key}"\r\n\r\n{value}\r\n'.encode()
                body += f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\nContent-Type: text/plain\r\n\r\n'.encode()+b'secreto\r\n'+f'--{boundary}--\r\n'.encode()
                return request('POST', '/api/collections/attachments/records', token=token, headers={'Content-Type': 'multipart/form-data; boundary='+boundary}, raw=body)
            resource = expect(upload(alice, n['id'], atoken), 200)
            foreign_note = create('notes', {**base_note, 'owner': bob, 'notebook': b['id']}, btoken)
            expect(upload(alice, foreign_note['id'], atoken), 400)
            expect(get('attachments', resource['id'], btoken), 404)
            expect(patch('attachments', resource['id'], {'owner': bob}, atoken), 403)
            file_path = f'/api/files/attachments/{resource["id"]}/{resource["file"]}'
            expect(request('GET', file_path), 404)
            bt = expect(request('POST', '/api/files/token', {}, btoken), 200)['token']
            expect(request('GET', file_path+'?token='+bt), 404)
            at = expect(request('POST', '/api/files/token', {}, atoken), 200)['token']
            assert expect(request('GET', file_path+'?token='+at), 200) == b'secreto'
            print('PASS: protected uploads/downloads and foreign note references')
            # Restore and trash remain ordinary owner updates; hard deletion requires trash.
            expect(request('DELETE', f'/api/collections/notes/records/{n["id"]}', token=atoken), 404)
            expect(request('DELETE', f'/api/collections/notebooks/records/{a["id"]}', token=atoken), 400)
            expect(patch('notes', n['id'], {'deleted': True, 'version': 3}, atoken, {'X-Expected-Version': '2'}), 200)
            expect(upload(alice, n['id'], atoken), 400)
            expect(patch('notes', n['id'], {'deleted': False, 'version': 4}, atoken, {'X-Expected-Version': '3'}), 200)
            expect(patch('notes', n['id'], {'deleted': True, 'version': 5}, atoken, {'X-Expected-Version': '4'}), 200)
            expect(request('DELETE', f'/api/collections/notes/records/{n["id"]}', token=atoken), 204)
            expect(get('attachments', resource['id'], atoken), 404)
            print('PASS: trash, restore, notebook deletion guard and attachment cascade')
            def snapshot(collection):
                rows = expect(request('GET', f'/api/collections/{collection}/records?perPage=500&sort=id', token=admin), 200)
                return {row['id']: row for row in rows['items']}
            old = {name: snapshot(name) for name in ['users', 'notebooks', 'notes', 'attachments']}
            seed = str(Path(__file__).resolve().parents[1] / 'pb/datos.mjs')
            env = {**os.environ, 'PB_URL': base, 'PB_ADMIN_EMAIL': 'schema@example.test', 'PB_ADMIN_PASSWORD': password, 'OWNER_EMAIL': 'alice@example.test'}
            for run in range(2):
                seeded = subprocess.run(['node', seed], env=env, capture_output=True, text=True)
                assert seeded.returncode == 0, seeded.stderr
                current = {name: snapshot(name) for name in old}
                for name, records in old.items():
                    for record_id, record in records.items():
                        assert current[name][record_id] == record, f'Seed changed existing {name}/{record_id}'
                if run == 0:
                    first_seed = current
                    assert len(current['notes']) == len(old['notes']) + 6
                    assert len(current['attachments']) == len(old['attachments']) + 3
                else:
                    assert first_seed == current, 'Second seed run changed or duplicated data'
            print('PASS: sample data runs twice, uploads protected files and preserves existing records')
            if args.web:
                with socket.socket() as sock:
                    sock.bind(('127.0.0.1', 0))
                    web_port = sock.getsockname()[1]
                origin = f'http://127.0.0.1:{web_port}'
                grants = {}
                token_requests = []
                class IdentityProvider(http.server.BaseHTTPRequestHandler):
                    def log_message(self, *_):
                        pass
                    def send_json(self, status, value):
                        self.send_response(status)
                        self.send_header('Content-Type', 'application/json')
                        self.end_headers()
                        self.wfile.write(json.dumps(value).encode())
                    def do_GET(self):
                        parsed = urllib.parse.urlparse(self.path)
                        if parsed.path == '/authorize':
                            query = urllib.parse.parse_qs(parsed.query)
                            redirect = query['redirect_uri'][0]
                            if redirect != origin+'/auth/callback':
                                return self.send_json(400, {'error': 'invalid_redirect_uri'})
                            code = secrets.token_urlsafe(16)
                            grants[code] = (query['code_challenge'][0], redirect)
                            callback = redirect+'?'+urllib.parse.urlencode({'code': code, 'state': query['state'][0]})
                            self.send_response(302)
                            self.send_header('Location', callback)
                            self.end_headers()
                        elif parsed.path == '/userinfo':
                            self.send_json(200, {'sub': 'local-alice', 'email': 'alice@example.test', 'email_verified': True, 'name': 'Alice'})
                        else:
                            self.send_json(404, {})
                    def do_POST(self):
                        fields = urllib.parse.parse_qs(self.rfile.read(int(self.headers['Content-Length'])).decode())
                        token_requests.append(fields)
                        grant = grants.pop(fields.get('code', [''])[0], None)
                        verifier = fields.get('code_verifier', [''])[0]
                        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
                        if not grant or challenge != grant[0] or fields.get('redirect_uri', [''])[0] != grant[1]:
                            return self.send_json(400, {'error': 'invalid_grant'})
                        self.send_json(200, {'access_token': 'local-token', 'token_type': 'Bearer', 'expires_in': 3600})
                identity = http.server.ThreadingHTTPServer(('127.0.0.1', 0), IdentityProvider)
                identity_thread = threading.Thread(target=identity.serve_forever, daemon=True)
                identity_thread.start()
                identity_url = f'http://127.0.0.1:{identity.server_port}'
                expect(request('PATCH', '/api/collections/users', {'oauth2': {'enabled': True, 'providers': [{'name': 'oidc', 'displayName': 'Local test identity', 'clientId': 'local-client', 'clientSecret': 'local-client-secret', 'pkce': True, 'authURL': identity_url+'/authorize', 'tokenURL': identity_url+'/token', 'userInfoURL': identity_url+'/userinfo'}]}}, admin), 200)
                asr_state={'mode':'ok','requests':0,'spanish':False}
                class SpeechService(http.server.BaseHTTPRequestHandler):
                    def log_message(self,*_): pass
                    def do_POST(self):
                        payload=self.rfile.read(int(self.headers['Content-Length']))
                        asr_state['requests']+=1
                        asr_state['spanish']=b'name="language"\r\n\r\nes' in payload
                        assert self.path=='/v1/audio/transcriptions' and b'RIFF' in payload and asr_state['spanish']
                        self.send_response(503 if asr_state['mode']=='fail' else 200)
                        self.send_header('Content-Type','application/json');self.end_headers()
                        self.wfile.write(json.dumps({'text':'' if asr_state['mode']=='empty' else 'Dictado de prueba. <b>Texto literal</b>.'}).encode())
                speech=http.server.ThreadingHTTPServer(('127.0.0.1',0),SpeechService)
                threading.Thread(target=speech.serve_forever,daemon=True).start()
                project = Path(__file__).resolve().parents[1]
                web_env = {**os.environ, 'POCKETBASE_URL': base, 'PUBLIC_BASE_URL': origin, 'TINYASR_URL': f'http://127.0.0.1:{speech.server_port}'}
                web_log = tempfile.TemporaryFile()
                web = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', str(web_port)], cwd=project, env=web_env, stdout=web_log, stderr=web_log)
                def web_request(method, path, body=None, cookie=None, headers=None, raw=None):
                    h = {'Content-Type': 'application/json', 'Origin': origin, **(headers or {})}
                    if cookie:
                        h['Cookie'] = cookie
                    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
                    try:
                        with urllib.request.urlopen(urllib.request.Request(origin+path, data, headers=h, method=method)) as r:
                            payload = r.read()
                            value = json.loads(payload or 'null') if r.headers.get('Content-Type', '').startswith('application/json') else payload
                            return r.status, value, r.headers.get('Set-Cookie', '').split(';')[0]
                    except urllib.error.HTTPError as e:
                        return e.code, json.loads(e.read()), ''
                try:
                    for _ in range(150):
                        try:
                            if web_request('GET', '/api/session')[0] == 401:
                                break
                        except OSError:
                            pass
                        if web.poll() is not None:
                            web_log.seek(0)
                            raise AssertionError(web_log.read().decode())
                        time.sleep(.1)
                    status, _, acookie = web_request('POST', '/api/session', headers={'Authorization': 'Bearer '+atoken})
                    assert status == 200 and acookie.startswith('notes_pb='), status
                    _, _, bcookie = web_request('POST', '/api/session', headers={'Authorization': 'Bearer '+btoken})
                    assert web_request('GET', '/api/bootstrap')[0] == 401
                    assert web_request('POST', '/api/notebooks', {'name': 'CSRF'}, acookie, {'Origin': 'https://other.invalid'})[0] == 403
                    _, api_book, _ = web_request('POST', '/api/notebooks', {'name': 'Web test'}, acookie)
                    status, api_note, _ = web_request('POST', '/api/notes', {'notebook': api_book['id']}, acookie)
                    assert status == 201, api_note
                    assert web_request('GET', '/api/notes/'+api_note['id'], cookie=bcookie)[0] == 404
                    _, capture_book, _ = web_request('POST', '/api/notebooks', {'name': 'Capture API fixture'}, acookie)
                    capture_input={'notebook':capture_book['id'],'title':'Capture API fixture','url':'https://example.test/page?a=1&b=2','selection':'<script>evil()</script>','comment':'A thought <b>literal</b>'}
                    assert web_request('POST','/api/captures',capture_input)[0]==401
                    assert web_request('POST','/api/captures',capture_input,acookie,{'Origin':'https://other.invalid'})[0]==403
                    assert web_request('POST','/api/captures',{**capture_input,'notebook':b['id']},acookie)[0]==404
                    assert web_request('POST','/api/captures',{**capture_input,'url':'javascript:alert(1)'},acookie)[0]==400
                    assert web_request('POST','/api/captures',{**capture_input,'selection':'x'*20001},acookie)[0]==400
                    capture_status,captured,_=web_request('POST','/api/captures',capture_input,acookie)
                    assert capture_status==201 and captured['version']==1 and captured['notebook']==capture_book['id'],captured
                    assert '&lt;script&gt;' in captured['content'] and '<script>' not in captured['content'] and '<b>' not in captured['content'],captured
                    assert web_request('GET','/api/notes/'+captured['id'],cookie=bcookie)[0]==404
                    print('PASS: quick capture authentication, CSRF, notebook ownership, URL and size validation, atomic creation and literal text')
                    api_note.update(title='Desde la web', content='<p>Texto seguro</p><script>evil()</script>')
                    status, saved, _ = web_request('PUT', '/api/notes/'+api_note['id'], api_note, acookie)
                    assert status == 200 and saved['version'] == 2 and 'script' not in saved['content'], saved
                    assert web_request('PUT', '/api/notes/'+api_note['id'], api_note, acookie)[0] == 409
                    _, rows, _ = web_request('GET', '/api/notes?q=Texto', cookie=acookie)
                    assert any(row['id'] == api_note['id'] and 'Texto' in row['preview'] for row in rows), rows
                    status, resource, _ = web_request('POST', '/api/notes/'+api_note['id']+'/attachments', cookie=acookie, headers={'X-Filename': 'privado.txt', 'Content-Type': 'text/plain'}, raw=b'adjunto privado')
                    assert status == 201, resource
                    assert web_request('GET', '/api/attachments/'+resource['id'], cookie=bcookie)[0] == 404
                    assert web_request('GET', '/api/attachments/'+resource['id'])[0] == 401
                    status, file_content, _ = web_request('GET', '/api/attachments/'+resource['id'], cookie=acookie)
                    assert status == 200 and file_content == b'adjunto privado'
                    delete_path = '/api/attachments/'+resource['id']
                    assert web_request('DELETE', delete_path)[0] == 401
                    assert web_request('DELETE', delete_path, cookie=bcookie)[0] == 404
                    assert web_request('DELETE', delete_path, cookie=acookie, headers={'Origin': 'https://other.invalid'})[0] == 403
                    saved['content'] = '<p><a href="'+delete_path+'">privado.txt</a></p>'
                    status, saved, _ = web_request('PUT', '/api/notes/'+saved['id'], saved, acookie)
                    assert status == 200
                    assert web_request('DELETE', delete_path, cookie=acookie)[0] == 409
                    assert web_request('GET', delete_path, cookie=acookie)[0] == 200
                    saved.update(content='<p>Texto seguro</p>', deleted=True)
                    status, saved, _ = web_request('PUT', '/api/notes/'+saved['id'], saved, acookie)
                    assert status == 200
                    assert web_request('DELETE', delete_path, cookie=acookie)[0] == 400
                    saved['deleted'] = False
                    status, saved, _ = web_request('PUT', '/api/notes/'+saved['id'], saved, acookie)
                    assert status == 200
                    assert web_request('DELETE', delete_path, cookie=acookie)[0] == 200
                    assert web_request('GET', delete_path, cookie=acookie)[0] == 404
                    print('PASS: attachment deletion enforces session, ownership, CSRF, live references and trash protection')
                    # A minimal real ENEX roundtrip through preview, confirm, file storage and dedupe.
                    enex = b'<en-export><note><title>Migrada</title><created>20261213T120000Z</created><updated>20261214T120000Z</updated><tag>Prueba</tag><content><![CDATA[<en-note><p>Desde Evernote</p><en-media type="text/plain" hash="5d41402abc4b2a76b9719d911017c592"/></en-note>]]></content><resource><data encoding="base64">aGVsbG8=</data><mime>text/plain</mime><resource-attributes><file-name>hola.txt</file-name></resource-attributes></resource></note></en-export>'
                    status, preview, _ = web_request('POST', '/api/imports', cookie=acookie, raw=enex)
                    assert status == 200 and not preview['notes'][0]['duplicate'], preview
                    assert web_request('POST', '/api/imports/'+preview['id'], {'notebook': api_book['id']}, bcookie)[0] == 404
                    status, report, _ = web_request('POST', '/api/imports/'+preview['id'], {'notebook': api_book['id']}, acookie)
                    assert status == 200 and report['imported'] == 1 and not report['warnings'], report
                    _, preview, _ = web_request('POST', '/api/imports', cookie=acookie, raw=enex)
                    assert preview['notes'][0]['duplicate']
                    _, report, _ = web_request('POST', '/api/imports/'+preview['id'], {'notebook': api_book['id']}, acookie)
                    assert report['imported'] == 0 and report['skipped'] == 1
                    # Voice requests require session, CSRF, note ownership and bounded PCM; they never save audio or edit notes.
                    buf=io.BytesIO()
                    with wave.open(buf,'wb') as sound:
                        sound.setnchannels(1);sound.setsampwidth(2);sound.setframerate(16000);sound.writeframes(b'\0\0'*16000)
                    voice=buf.getvalue();voice_path='/api/notes/'+api_note['id']+'/dictation';voice_headers={'Content-Type':'audio/wav'}
                    assert web_request('POST',voice_path,headers=voice_headers,raw=voice)[0]==401
                    assert web_request('POST',voice_path,cookie=bcookie,headers=voice_headers,raw=voice)[0]==404
                    assert web_request('POST',voice_path,cookie=acookie,headers={**voice_headers,'Origin':'https://other.invalid'},raw=voice)[0]==403
                    assert web_request('POST',voice_path,cookie=acookie,headers=voice_headers,raw=b'bad')[0]==400
                    assert web_request('POST',voice_path,cookie=acookie,headers=voice_headers,raw=b'x'*(1920044+1))[0]==413
                    assert asr_state['requests']==0
                    _, before_voice, _=web_request('GET','/api/notes/'+api_note['id'],cookie=acookie)
                    status, transcript, _=web_request('POST',voice_path,cookie=acookie,headers=voice_headers,raw=voice)
                    assert status==200 and transcript['text']=='Dictado de prueba. <b>Texto literal</b>.' and transcript['language']=='es'
                    asr_state['mode']='empty';assert web_request('POST',voice_path,cookie=acookie,headers=voice_headers,raw=voice)[0]==422
                    asr_state['mode']='fail';assert web_request('POST',voice_path,cookie=acookie,headers=voice_headers,raw=voice)[0]==503
                    asr_state['mode']='ok'
                    _, after_voice, _=web_request('GET','/api/notes/'+api_note['id'],cookie=acookie)
                    assert before_voice==after_voice
                    print('PASS: dictation ownership, CSRF, PCM validation, duration cap, Spanish, empty speech and service failure without modifying notes')
                    # Authenticated offline ZIP exports preserve bytes and exclude foreign users/trash by default.
                    assert web_request('GET', '/api/exports?scope=all')[0] == 401
                    assert web_request('GET', '/api/exports?scope=note&id='+api_note['id'], cookie=bcookie)[0] == 404
                    assert web_request('GET', '/api/exports?scope=notebook&id='+api_book['id'], cookie=bcookie)[0] == 404
                    assert web_request('GET', '/api/exports?scope=bad', cookie=acookie)[0] == 400
                    status, exported, _ = web_request('GET', '/api/exports?scope=notebook&id='+api_book['id'], cookie=acookie)
                    assert status == 200
                    with zipfile.ZipFile(io.BytesIO(exported)) as archive:
                        metadata=json.loads(archive.read('metadata.json'))
                        assert metadata['format']=='notes-export' and metadata['schemaVersion']==1
                        assert {n['title'] for n in metadata['notes']}=={'Desde la web','Migrada'}
                        assert len(metadata['attachments'])==1
                        resource=metadata['attachments'][0]
                        assert archive.read(resource['path'])==b'hello'
                        migrated=next(n for n in metadata['notes'] if n['title']=='Migrada')
                        html=archive.read(migrated['path']).decode()
                        assert 'adjuntos/' in html and '/api/attachments/' not in html
                        assert 'index.html' in archive.namelist() and 'token=' not in html
                    _, trashed, _ = web_request('POST', '/api/notes', {'notebook':api_book['id']}, acookie)
                    trashed.update(title='Export trash fixture', deleted=True)
                    assert web_request('PUT', '/api/notes/'+trashed['id'], trashed, acookie)[0]==200
                    for suffix,expected in [('',2),('&trash=1',3)]:
                        status, payload, _ = web_request('GET', '/api/exports?scope=notebook&id='+api_book['id']+suffix, cookie=acookie)
                        assert status==200
                        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                            assert len(json.loads(archive.read('metadata.json'))['notes'])==expected
                    status, payload, _ = web_request('GET', '/api/exports?scope=note&id='+api_note['id'], cookie=acookie)
                    assert status==200
                    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                        assert [n['id'] for n in json.loads(archive.read('metadata.json'))['notes']]==[api_note['id']]
                    status, payload, _ = web_request('GET', '/api/exports?scope=all', cookie=bcookie)
                    assert status==200
                    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                        assert api_note['id'] not in {n['id'] for n in json.loads(archive.read('metadata.json'))['notes']}
                    print('PASS: ZIP scopes, offline HTML and attachment bytes, metadata, trash selection and user isolation')
                    # Notebook management and pinning are per-owner and preserve note contents and versions.
                    _, extra_book, _=web_request('POST','/api/notebooks',{'name':'Organization fixture'},acookie)
                    assert web_request('PUT','/api/notebooks/'+extra_book['id'],{'name':'Renamed fixture'},bcookie)[0]==404
                    status, result, _=web_request('PUT','/api/notebooks/'+extra_book['id'],{'name':'Renamed fixture'},acookie)
                    assert status==200 and any(b['name']=='Renamed fixture' for b in result['notebooks'])
                    ids=[b['id'] for b in result['notebooks']][::-1]
                    status, result, _=web_request('PUT','/api/notebooks/order',{'ids':ids},acookie)
                    assert status==200 and [b['id'] for b in result['notebooks']]==ids
                    assert web_request('PUT','/api/notebooks/order',{'ids':ids+[b['id']]},acookie)[0]==409
                    assert web_request('DELETE','/api/notebooks/'+api_book['id'],cookie=acookie)[0]==409
                    _, moving, _=web_request('POST','/api/notes',{'notebook':api_book['id']},acookie)
                    moving.update(title='Pinned organization fixture',content='<p>Keep this body</p>',pinned=True)
                    status, moving, _=web_request('PUT','/api/notes/'+moving['id'],moving,acookie)
                    assert status==200 and moving['pinned']
                    _, summaries, _=web_request('GET','/api/notes',cookie=acookie)
                    assert summaries[0]['id']==moving['id']
                    selection={'notebook':extra_book['id'],'notes':[{'id':moving['id'],'version':moving['version']}]}
                    assert web_request('POST','/api/notes/move',selection,bcookie)[0]==404
                    stale={**selection,'notes':[{'id':moving['id'],'version':moving['version']-1}]}
                    assert web_request('POST','/api/notes/move',stale,acookie)[0]==409
                    status, moved, _=web_request('POST','/api/notes/move',selection,acookie)
                    assert status==200 and len(moved['moved'])==1 and not moved['failed']
                    _, fresh, _=web_request('GET','/api/notes/'+moving['id'],cookie=acookie)
                    assert fresh['notebook']==extra_book['id'] and fresh['content']=='<p>Keep this body</p>' and fresh['pinned'] and fresh['version']==moving['version']+1
                    assert web_request('DELETE','/api/notebooks/'+extra_book['id'],cookie=acookie)[0]==409
                    _, empty_book, _=web_request('POST','/api/notebooks',{'name':'Empty delete fixture'},acookie)
                    assert web_request('DELETE','/api/notebooks/'+empty_book['id'],cookie=bcookie)[0]==404
                    assert web_request('DELETE','/api/notebooks/'+empty_book['id'],cookie=acookie)[0]==200
                    print('PASS: notebook rename/order/delete guards, pinned ordering and versioned bulk moves with ownership checks')
                    # Regression: a single large base64 text node used to exhaust the Node heap.
                    payload = base64.b64encode(b'A' * (20 * 1024 * 1024))
                    large_enex = b'<en-export><note><title>Large import fixture</title><created>20261229T120000Z</created><updated>20261229T120000Z</updated><content><![CDATA[<en-note>Large attachment</en-note>]]></content><resource><data encoding="base64">'+payload+b'</data><mime>application/octet-stream</mime></resource></note>'+b'<note><title>Small fixture</title><content><![CDATA[<en-note>Text</en-note>]]></content></note>'*144+b'</en-export>'
                    status, large_preview, _ = web_request('POST', '/api/imports', cookie=acookie, raw=large_enex)
                    assert status == 200 and len(large_preview['notes']) == 145 and large_preview['notes'][0]['resources'] == 1, (status, large_preview)
                    assert web_request('GET', '/api/bootstrap', cookie=acookie)[0] == 200
                    del payload, large_enex, large_preview
                    print('PASS: ~27 MB ENEX with 145 notes and a 20 MiB attachment previews without restarting the web process')
                    # Browser checks reuse only local test tokens and a local PocketBase endpoint.
                    browser_env = {**web_env, 'CN_TEST_ORIGIN': origin, 'CN_TEST_COOKIE': acookie, 'CN_TEST_NOTE': api_note['id'], 'CN_TEST_EXPORT_PATH': str(Path(folder)/'browser-export.zip')}
                    checked = subprocess.run(['node', str(project/'scripts/check-browser.mjs')], env=browser_env, capture_output=True, text=True)
                    assert checked.returncode == 0, checked.stdout+'\n'+checked.stderr+f' (local token exchanges: {len(token_requests)})'
                    print(checked.stdout.strip())
                    with zipfile.ZipFile(Path(folder)/'browser-export.zip') as archive:
                        metadata=json.loads(archive.read('metadata.json')); assert len(metadata['notes'])==1
                        exported_note=metadata['notes'][0]; assert exported_note['title']=='Edición desde el navegador exportada'
                        assert 'width="240"' in archive.read(exported_note['path']).decode()
                        assert len(metadata['attachments'])>=3 and archive.testzip() is None
                        offline_dir=Path(folder)/'offline'; archive.extractall(offline_dir)
                    offline_env={**os.environ,'CN_TEST_OFFLINE_NOTE':str(offline_dir/exported_note['path'])}
                    offline=subprocess.run(['node',str(project/'scripts/check-export-offline.mjs')],env=offline_env,capture_output=True,text=True)
                    assert offline.returncode==0,offline.stdout+'\n'+offline.stderr
                    print(offline.stdout.strip())
                    assert token_requests and all('code_verifier' in t for t in token_requests), 'OAuth PKCE was not exercised'
                    status, _, cleared = web_request('DELETE', '/api/session', cookie=acookie)
                    assert status == 200 and cleared == 'notes_pb='
                    print('PASS: web sessions, CSRF, note save/search/conflicts, private files and ENEX deduplication')
                except Exception:
                    web_log.seek(0)
                    print(web_log.read().decode(), flush=True)
                    raise
                finally:
                    web.terminate()
                    web.wait(timeout=10)
                    web_log.close()
                    speech.shutdown()
                    speech.server_close()
                    identity.shutdown()
                    identity.server_close()
            # The dashboard's Merge checkbox is the inverse of deleteMissing.
            rejected = request('PUT', '/api/collections/import', {'collections': schema, 'deleteMissing': True}, admin)
            assert rejected[0] == 400, rejected
            assert 'relation collection' in json.dumps(rejected[1]).lower(), rejected
            assert expect(request('GET', '/api/collections/users', token=admin), 200)['id'] == '_pb_users_auth_'
            print('PASS: reproduces missing relation error with Merge disabled; failed import rolls back')
            print('All PocketBase schema checks passed (disposable local instance only).')
        finally:
            process.terminate()
            try:
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait()


if __name__ == '__main__':
    main()
