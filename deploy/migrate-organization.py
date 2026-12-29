#!/usr/bin/env python3
"""Add only notebooks.position and notes.pinned, using a temporary local admin."""
import datetime,json,os,secrets,subprocess,sys
from pathlib import Path
script=Path(__file__).with_name('organization-schema.mjs').read_text()
email='notes-migration-'+secrets.token_hex(16)+'@gestion.invalid'
password=secrets.token_urlsafe(48)
container='suite-app-notes'
created=False
try:
    info=json.loads(subprocess.check_output(['docker','inspect',container],stderr=subprocess.DEVNULL))[0]
    if info['Config'].get('Labels',{}).get('suite.app')!='notes':
        raise RuntimeError('Unexpected app container')
    created=True
    subprocess.run(['docker','exec',container,'/pb/pocketbase','superuser','upsert',email,password,'--dir=/pb/pb_data'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    image=subprocess.check_output(['docker','inspect','notes','--format','{{.Image}}'],stderr=subprocess.DEVNULL).decode().strip()
    config={'api':'http://127.0.0.1:8090/api','identity':email,'password':password}
    def run(mode):
        return subprocess.check_output(['docker','run','--rm','-i','--network','container:'+container,'--read-only','--cap-drop=ALL','--security-opt=no-new-privileges','--memory=128m','--pids-limit=50','--entrypoint=node',image,'--input-type=module','-e',script],input=json.dumps({**config,'mode':mode}).encode(),stderr=subprocess.DEVNULL)
    before=json.loads(run('inspect'))
    backup=Path('/home/ubuntu/docker/notes/backups')
    backup.mkdir(mode=0o700,parents=True,exist_ok=True)
    name=backup/('schema-organization-'+datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S')+'-'+secrets.token_hex(3)+'.json')
    fd=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w') as stream:json.dump(before,stream)
    result=run('apply').decode().strip()
    if result!='NOTES_ORGANIZATION_SCHEMA_OK':raise RuntimeError('Unexpected migration response')
    print(result)
except Exception:
    print('Notes organization schema migration failed; application deployment stopped.',file=sys.stderr)
    sys.exit(1)
finally:
    if created:
        result=subprocess.run(['docker','exec',container,'/pb/pocketbase','superuser','delete',email,'--dir=/pb/pb_data'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        if result.returncode:
            print('Temporary schema administrator cleanup failed. Review the Notes PocketBase instance.',file=sys.stderr)
            sys.exit(1)
