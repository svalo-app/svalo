#!/usr/bin/env python3
"""Makes data/leaked.bin: passwords of 15 to 128 signs that stand in public lists of leaked ones, so that nobody takes one.

  python3 -I tools/leaked.py <list>...

The lists (SecLists, MIT): Leaked-Databases/rockyou.txt, Common-Credentials/xato-net-10-million-passwords.txt and
Common-Credentials/Pwdb_top-10000000.txt. Only the first 5 bytes of each SHA-256 are kept, sorted: no password can be read out of it,
and a password that is in no list is refused by mistake once in 2^40 / 650,000 = 1.7 million.
"""
import hashlib, pathlib, sys, unicodedata
found = set()
for name in sys.argv[1:]:
    with open(name, 'rb') as lines:
        for line in lines:
            try: text = unicodedata.normalize('NFC', line.rstrip(b'\r\n').decode()).lower()
            except UnicodeDecodeError: continue
            if 15 <= len(text) <= 128: found.add(hashlib.sha256(text.encode()).digest()[:5])
to = pathlib.Path(__file__).parent.parent / 'data' / 'leaked.bin'
to.write_bytes(b''.join(sorted(found)))
print(len(found), 'in', to)
