"""Shared server-side connection profiles. Keys are plaintext, never returned to UI."""
import json
import os
from pathlib import Path
import secrets
import tempfile
import threading

PROFILE_PATH = Path(__file__).resolve().parent / 'data' / 'llm_profiles.json'
LOCK = threading.RLock()


def load():
    with LOCK:
        if not PROFILE_PATH.exists():
            return []
        try:
            document = json.loads(PROFILE_PATH.read_text(encoding='utf-8'))
            profiles = document['profiles']
            if not isinstance(profiles, list) or any(not isinstance(p, dict) or any(not isinstance(p.get(k), str) for k in ('id', 'name', 'url', 'model', 'key')) for p in profiles):
                raise ValueError()
            return profiles
        except (ValueError, KeyError, TypeError):
            raise ValueError('LLM 설정 JSON이 손상되었습니다. 파일을 확인하세요. 자동으로 덮어쓰지 않습니다.') from None


def write(profiles):
    PROFILE_PATH.parent.mkdir(parents=True, exist_ok=True)
    descriptor, name = tempfile.mkstemp(prefix='.llm_profiles-', suffix='.tmp', dir=PROFILE_PATH.parent)
    try:
        with os.fdopen(descriptor, 'w', encoding='utf-8') as output:
            json.dump({'version': 1, 'profiles': profiles}, output, ensure_ascii=False, indent=2)
            output.flush()
            os.fsync(output.fileno())
        os.chmod(name, 0o600)
        os.replace(name, PROFILE_PATH)
    finally:
        if os.path.exists(name):
            os.unlink(name)


def save(body, validate_url):
    name, url, key, model = (body.get(k, '') for k in ('name', 'url', 'key', 'model'))
    if not all(isinstance(v, str) for v in (name, url, key, model)) or not 1 <= len(name.strip()) <= 100 or len(url) > 2048 or len(key) > 8000 or '\n' in key or '\r' in key or len(model) > 200:
        raise ValueError('프로필 이름·URL·키·모델 입력을 확인하세요.')
    url = url.strip().rstrip('/')
    validate_url(url)
    with LOCK:
        profiles = load()
        identifier = body.get('id')
        old = next((p for p in profiles if p['id'] == identifier), None)
        if identifier and not old:
            raise ValueError('프로필이 삭제되었습니다. 목록을 다시 불러오세요.')
        if len(profiles) >= 100 and not old:
            raise ValueError('프로필은 최대 100개까지 저장할 수 있습니다.')
        if not key and old and old['url'] == url and not body.get('clearKey'):
            key = old['key']
        profile = {'id': old['id'] if old else secrets.token_hex(16), 'name': name.strip(), 'url': url, 'model': model.strip(), 'key': key}
        profiles = [profile if p['id'] == profile['id'] else p for p in profiles] if old else profiles + [profile]
        write(profiles)
        return profile


def delete(identifier):
    with LOCK:
        profiles = load()
        if not any(p['id'] == identifier for p in profiles):
            raise ValueError('프로필을 찾을 수 없습니다.')
        write([p for p in profiles if p['id'] != identifier])


def public(profile):
    return {k: profile[k] for k in ('id', 'name', 'url', 'model')} | {'hasKey': bool(profile['key'])}
