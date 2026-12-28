import os
WORK = os.path.abspath(os.environ.get('SCANS', 'scans-work'))
HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(HERE, '..', '..', 'public')
for d in ('out', 'tmp', 'pack'): os.makedirs(os.path.join(WORK, d), exist_ok=True)
os.chdir(WORK)
